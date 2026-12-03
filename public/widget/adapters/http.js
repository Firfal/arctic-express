// HTTP adapter: the real backend, as defined in src/lib/contract.ts.
//
//   POST /api/negotiations                 StartNegotiationRequest -> { view, token }
//   POST /api/negotiations/[id]/messages   PostMessageRequest      -> { view }
//   GET  /api/negotiations/[id]            polled                  -> { view }
//   GET  /api/market-briefs/[productId]    competitor prices with sources
//
// The server answers with a whole NegotiationView each time. This file turns it
// into the widget's events (see docs/widget.md). It is the only file that knows
// the route shapes: if the contract changes, change it here.

const POLL_MS = 2000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CONCESSION_LABELS = {
  free_shipping: 'Free shipping',
  bundle: 'Bundle deal',
  second_item: 'Second item included'
};

async function call(ctx, path, init) {
  if (path.startsWith('/negotiations/') && ctx.negotiationToken) {
    const headers = new Headers(init?.headers);
    headers.set('X-Negotiation-Token', ctx.negotiationToken);
    init = { ...init, headers, redirect: 'error' };
  }
  let res;
  try {
    res = await fetch(ctx.apiUrl + path, init);
  } catch {
    throw Object.assign(new Error('Network error'), { code: 'network' });
  }
  if (res.ok) return res.json();
  let error = {};
  try { error = (await res.json()).error || {}; } catch { /* not JSON */ }
  throw Object.assign(new Error(error.message || `Request failed (${res.status})`), { code: error.code, status: res.status });
}
const post = (ctx, path, body) =>
  call(ctx, path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

// Per-negotiation memory: which messages the UI drew itself, and the market brief.
const memory = new Map();
const mem = (id) => memory.get(id) || memory.set(id, { echo: [], echoed: new Map(), brief: null }).get(id);

const storageKey = (ctx) => `nc:neg:${ctx.apiUrl}:${ctx.websiteId}:${ctx.sessionId}:${ctx.productId}`;
function remember(ctx, id, token) {
  try { localStorage.setItem(storageKey(ctx), JSON.stringify({ id, token })); } catch { /* storage blocked */ }
}
function recall(ctx) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(ctx)));
    return typeof saved?.id === 'string' && typeof saved.token === 'string' ? saved : null;
  } catch { return null; }
}

function toProduct(p) {
  return { id: p.id, name: p.name, description: p.description, priceCents: p.listPriceCents, currency: p.currency, image: p.imageUrl };
}

function mentionsCompetitor(text, brief) {
  const t = text.toLowerCase();
  return brief.competitorPrices.some((c) => {
    let host = '';
    try { host = new URL(c.sourceUrl).hostname.replace(/^www\./, ''); } catch { /* bad url */ }
    return (c.competitorName && c.competitorName.length > 2 && t.includes(c.competitorName.toLowerCase())) || (host && t.includes(host));
  });
}

// Offers, until the contract carries them as data (docs/widget.md, proposal 1).
//
// The engine refuses any seller reply that quotes an amount the server did not
// accept (reviewSellerText in src/features/negotiation/policy.ts). So an amount
// under the list price in a seller message is a price the buyer can really have,
// and the widget may show it as an offer card. Besides accepted prices, a reply
// may only quote competitor prices, savings and order totals; those are filtered
// out here: savings fall under half the list price, totals reach it or exceed it,
// and competitor prices are the ones named in the market brief.
// The card decides nothing: "Accept" sends a sentence, and the server closes the
// deal or not.
const AMOUNT = /(?:€|\bEUR|\beuros?)\s?(\d[\d.,]*)|(\d[\d.,]*)\s?(?:€|EUR\b|euros?\b)/gi;
function toCents(raw) {
  let t = raw.replace(/[.,]+$/, '');
  if (/[.,]\d{1,2}$/.test(t)) {
    const i = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
    t = `${t.slice(0, i).replace(/[.,]/g, '')}.${t.slice(i + 1)}`;
  } else t = t.replace(/[.,]/g, '');
  const n = Math.round(parseFloat(t) * 100);
  return Number.isFinite(n) ? n : null;
}
function inferOffer(text, product, competitor) {
  const list = product.listPriceCents;
  const prices = [];
  for (const match of text.matchAll(AMOUNT)) {
    const cents = toCents(match[1] || match[2] || '');
    if (cents && cents < list && cents * 2 > list && !competitor.has(cents)) prices.push(cents);
  }
  if (!prices.length) return null;
  // Quantity: "for 2", "for the 2 parkas", "2 units", "2 parkas" (the product's own noun).
  const noun = (product.name || '').trim().split(/\s+/).pop().replace(/[^\p{L}]/gu, '');
  const patterns = [
    /\b(?:for|x|×)\s?(?:the |all |your |both )?(\d{1,3})\b(?!\s?(?:€|eur|days?|hours?|%|[.,]\d))/i,
    /\b(\d{1,3})\s?(?:units?|pieces?|pcs|items?)\b/i
  ];
  if (noun.length > 2) patterns.push(new RegExp(`\\b(\\d{1,3})\\s+(?:[\\p{L}-]+\\s+){0,3}${noun}(?:s|es)?\\b`, 'iu'));
  let quantity = null;
  for (const re of patterns) {
    const q = re.exec(text);
    if (q) { quantity = Math.max(1, parseInt(q[1], 10)); break; }
  }
  return { unitPriceCents: Math.min(...prices), quantity };
}

const ASKS_MARKET = /competitor|compar|cheaper|elsewhere|other (?:store|shop|site|seller)s?|market price/i;

// Structured activity is stored as system text alongside the transcript.
const ACTIVITY_PREFIX = 'Negotiation activity: ';
function parseActivity(msg) {
  try {
    const activity = JSON.parse(msg.text.slice(ACTIVITY_PREFIX.length));
    return activity && typeof activity === 'object' ? activity : null;
  } catch { return null; }
}

function marketEvent(id, all, details) {
  // Keep each cited link in structured activity; preserve legacy offer deduplication.
  const seenRows = new Set();
  const prices = all.filter((c) => {
    const k = `${c.competitorName}|${c.priceCents}|${details ? c.sourceUrl : ""}`;
    return seenRows.has(k) ? false : seenRows.add(k);
  });
  return {
    id, type: 'market',
    market: {
      provider: 'keenable',
      ...details,
      competitors: prices.map((c) => ({ seller: c.competitorName, title: c.title, priceCents: c.priceCents, currency: c.currency, url: c.sourceUrl }))
    }
  };
}

function toEvents(view) {
  const { negotiation, product, messages, deal } = view;
  const m = mem(negotiation.id);
  const buyerRole = negotiation.buyerKind === 'agent' ? 'buyer_agent' : 'buyer';
  const events = [{ id: `product:${product.id}`, type: 'product', product: toProduct(product) }];

  const dealOffer = deal && {
    id: `deal:${deal.id}`, type: 'offer',
    offer: {
      id: deal.id, by: 'seller', status: 'accepted',
      listPriceCents: product.listPriceCents, priceCents: deal.agreedPriceCents,
      quantity: deal.quantity, currency: deal.currency,
      concessions: (deal.concessions || []).map((c) => CONCESSION_LABELS[c] || c)
    }
  };
  const checkout = (id, url) => ({
    id, type: 'checkout',
    checkout: {
      url, provider: 'creem', offerId: deal ? deal.id : null,
      priceCents: deal ? deal.agreedPriceCents * deal.quantity : null,
      currency: deal ? deal.currency : product.currency
    }
  });
  let dealShown = false;
  let askedMarket = false;
  let standingPrice = null;
  let standingQuantity = 1;
  let standingOfferQuantity = null;
  let linkShown = false;
  let paymentShown = false;
  let briefShown = false;
  let checkedClaim = false;
  let legacyPriceCheck = false;
  const researchById = new Map();
  const competitorPrices = new Set((m.brief?.competitorPrices || []).map((c) => c.priceCents));

  for (const msg of messages) {
    const duplicatePriceCheck = legacyPriceCheck && msg.role === 'system' && msg.text.startsWith('Price check: ');
    legacyPriceCheck = false;
    if (duplicatePriceCheck) continue;

    if (msg.role === 'system' && msg.text.startsWith(ACTIVITY_PREFIX)) {
      const activity = parseActivity(msg);
      if (!activity) continue;
      if (activity.kind === 'researching') {
        checkedClaim = true;
        const { id, query, operation, competitorName, claimedPriceCents } = activity;
        const details = { id, query, operation, competitorName, claimedPriceCents, status: 'researching' };
        researchById.set(id, details);
        events.push(marketEvent(msg.id, [], details));
      } else if (activity.kind === 'research_result') {
        checkedClaim = true;
        const sources = activity.sources || [];
        for (const source of sources) competitorPrices.add(source.priceCents);
        events.push(marketEvent(msg.id, sources, {
          ...researchById.get(activity.id), id: activity.id, status: activity.status, reason: activity.reason
        }));
        legacyPriceCheck = activity.status === 'found';
      } else if (activity.kind === 'market_brief') {
        briefShown = true;
        const sources = activity.sources || [];
        for (const source of sources) competitorPrices.add(source.priceCents);
        events.push(marketEvent(msg.id, sources, { status: 'brief' }));
      } else if (activity.kind === 'seller_step' && activity.step === 'price_guard') {
        events.push({ id: msg.id, type: 'seller_step', step: 'price_guard' });
      }
    } else if (msg.role === 'system' && msg.kind === 'checkout_link') {
      if (dealOffer && !dealShown) { events.push(dealOffer); dealShown = true; }
      events.push(checkout(msg.id, msg.checkoutUrl));
      linkShown = true;
    } else if (msg.role === 'system' && msg.kind === 'payment_confirmed') {
      events.push({ id: msg.id, type: 'payment', status: 'paid', paidAt: msg.createdAt, receipt: msg.text });
      paymentShown = true;
    } else if (msg.kind === 'offer' && msg.offer) {
      // Proposed contract extension (docs/widget.md): a price the server accepted, as data.
      events.push({
        id: msg.id, type: 'offer',
        offer: {
          id: msg.id, by: 'seller', status: 'proposed', listPriceCents: product.listPriceCents,
          priceCents: msg.offer.unitPriceCents, quantity: msg.offer.quantity || 1, currency: product.currency,
          concessions: (msg.offer.concessions || []).map((c) => CONCESSION_LABELS[c] || c)
        }
      });
    } else if (msg.kind === 'market_evidence' && msg.competitorPrices) {
      // Proposed contract extension: the result of check_competitor_claim, as data.
      events.push(marketEvent(msg.id, msg.competitorPrices));
      briefShown = true;
    } else {
      const ev = { id: msg.id, type: 'message', role: msg.role === 'buyer' ? buyerRole : msg.role, text: msg.text };
      if (msg.role === 'buyer') {
        // The contract does not echo clientMessageId, so match our own messages by text.
        if (!m.echoed.has(msg.id)) {
          const i = m.echo.findIndex((e) => e.text === msg.text);
          if (i >= 0) m.echoed.set(msg.id, m.echo.splice(i, 1)[0].clientId);
        }
        if (m.echoed.has(msg.id)) ev.clientId = m.echoed.get(msg.id);
      }
      events.push(ev);
      const inferred = msg.role === 'seller' && !deal && inferOffer(msg.text, product, competitorPrices);
      // A quantity, once named, holds until the seller names another. The seller repeating
      // its standing price is not a new offer: the card already on screen stays the live one.
      if (inferred) {
        inferred.quantity = inferred.quantity || standingQuantity;
        standingQuantity = inferred.quantity;
      }
      const repeat = inferred && inferred.unitPriceCents === standingPrice && inferred.quantity === standingOfferQuantity;
      if (inferred && !repeat) {
        standingPrice = inferred.unitPriceCents;
        standingOfferQuantity = inferred.quantity;
        events.push({
          id: `offer:${msg.id}`, type: 'offer',
          offer: {
            id: `offer:${msg.id}`, by: 'seller', status: 'proposed', inferred: true,
            listPriceCents: product.listPriceCents, priceCents: inferred.unitPriceCents,
            quantity: inferred.quantity, currency: product.currency, concessions: []
          }
        });
      }
      // Until evidence arrives as data: when the seller names a competitor from
      // the Keenable brief, show the brief's prices and source links once.
      // Same when the buyer asked about the market in the message being answered.
      if (msg.role === 'buyer') {
        askedMarket = ASKS_MARKET.test(msg.text);
        checkedClaim = false;
      }
      if (msg.role === 'seller' && m.brief && !briefShown && !checkedClaim && (askedMarket || mentionsCompetitor(msg.text, m.brief))) {
        events.push(marketEvent(`market:${negotiation.id}`, m.brief.competitorPrices));
        briefShown = true;
      }
    }
  }
  if (dealOffer && !dealShown) events.push(dealOffer);
  if (deal && deal.checkoutUrl && !linkShown) events.push(checkout(`checkout:${deal.id}`, deal.checkoutUrl));
  // A deal whose payment link is not there yet (checkout still being created, or not configured).
  if (deal && !deal.checkoutUrl && !linkShown && deal.status !== 'paid') events.push(checkout(`checkout:${deal.id}:waiting`, null));
  if (deal && deal.status === 'paid' && !paymentShown) events.push({ id: `paid:${deal.id}`, type: 'payment', status: 'paid', paidAt: deal.paidAt });
  return events;
}

export const httpAdapter = {
  name: 'http',

  async start(ctx) {
    let view = null;
    const saved = recall(ctx);
    const known = ctx.negotiationId || saved?.id;
    if (saved?.id === known && saved) ctx.negotiationToken ||= saved.token;
    if (known) {
      try { view = (await call(ctx, `/negotiations/${encodeURIComponent(known)}`)).view; }
      catch (err) { if (err.status !== 404 || ctx.negotiationId) throw err; }
    }
    if (!view) {
      if (!ctx.productId) throw new Error('No product found on this page');
      const body = { productId: ctx.productId, buyerKind: ctx.buyerKind, channel: ctx.channel };
      if (ctx.buyerLabel) body.buyerLabel = ctx.buyerLabel;
      const created = await post(ctx, '/negotiations', body);
      view = created.view;
      ctx.negotiationToken = created.token;
    }
    const id = view.negotiation.id;
    remember(ctx, id, ctx.negotiationToken);
    call(ctx, `/market-briefs/${encodeURIComponent(view.product.id)}`)
      .then((r) => { if (r.brief && r.brief.competitorPrices.length) mem(id).brief = r.brief; })
      .catch(() => { /* no brief yet: the chat works without it */ });
    return { negotiationId: id, product: toProduct(view.product), events: toEvents(view) };
  },

  async send(ctx, input, onEvent) {
    const id = ctx.negotiationId;
    mem(id).echo.push({ text: input.text, clientId: input.clientId });
    const { view } = await post(ctx, `/negotiations/${encodeURIComponent(id)}/messages`, {
      text: input.text,
      clientMessageId: input.clientId
    });
    for (const ev of toEvents(view)) {
      // The answer arrives whole; reveal a new seller message word by word.
      if (ev.type === 'message' && ev.role === 'seller' && !ctx.seen(ev.id)) {
        for (const word of ev.text.split(/(?<=\s)/)) {
          onEvent({ type: 'message_delta', role: 'seller', messageId: ev.id, delta: word });
          await sleep(12);
        }
        ev.messageId = ev.id;
      }
      onEvent(ev);
    }
  },

  subscribe(ctx, getCursor, onEvent) {
    let stopped = false;
    let timer;
    const tick = async () => {
      try {
        const { view } = await call(ctx, `/negotiations/${encodeURIComponent(ctx.negotiationId)}`);
        if (!stopped) toEvents(view).forEach(onEvent);
      } catch { /* offline for a moment: try again on the next tick */ }
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => { stopped = true; clearTimeout(timer); };
  }
};
