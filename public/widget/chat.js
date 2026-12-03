// Chat UI. Renders negotiation events; decides nothing about prices.
// All backend traffic goes through an adapter (./adapters): http or mock.
import { createAdapter } from './adapters/index.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
const money = (cents, cur) => {
  try { return new Intl.NumberFormat('en-IE', { style: 'currency', currency: cur || 'EUR' }).format(cents / 100); }
  catch { return `${(cents / 100).toFixed(2)} ${cur || ''}`; }
};
// Only http(s) links are ever rendered, and only in cards: message text is never linkified,
// so a link written by the model cannot become clickable.
const safeUrl = (u) => {
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; }
};
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'source'; } };

const embedded = window.parent !== window;
let parentOrigin = '*';
const toParent = (msg) => { if (embedded) window.parent.postMessage({ nc: 1, ...msg }, parentOrigin); };

const thread = $('thread');
const state = {
  cfg: null, adapter: null, ctx: null,
  open: false, started: null, busy: 0,
  product: null, offer: null, checkout: null, payment: { status: 'none' }, market: null,
  log: [], seen: new Set(), cursor: 0, unread: 0, stop: null,
  streams: new Map(), offerCards: new Map(), checkoutCard: null, typingEl: null
};

// ---- rendering -------------------------------------------------------------
// Now, and again after layout: a frame may not come at once (background tab, late fonts).
function scrollDown() {
  thread.scrollTop = thread.scrollHeight;
  requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
}
if (document.fonts && document.fonts.ready) document.fonts.ready.then(scrollDown);
if (window.ResizeObserver) new ResizeObserver(scrollDown).observe(thread);
function append(node) {
  if (state.typingEl) thread.insertBefore(node, state.typingEl); else thread.appendChild(node);
  scrollDown();
  return node;
}
function setTyping(on) {
  if (on && !state.typingEl) {
    state.typingEl = el('div', 'typing');
    state.typingEl.append(el('i'), el('i'), el('i'));
    thread.appendChild(state.typingEl);
    scrollDown();
  } else if (!on && state.typingEl) {
    state.typingEl.remove();
    state.typingEl = null;
  }
}

function bubble(role, text) {
  const wrap = el('div', `msg ${role}`);
  if (role === 'buyer_agent') wrap.append(el('div', 'who', 'Buyer\'s AI agent'));
  const b = el('div', 'bubble', text);
  wrap.append(b);
  wrap.bubble = b;
  return wrap;
}

function renderProduct(p) {
  const card = el('div', 'card product');
  const thumb = el('div', 'thumb');
  const img = p.image && safeUrl(new URL(p.image, state.cfg.pageUrl || location.href).href);
  if (img) thumb.style.backgroundImage = `url("${img.replace(/"/g, '%22')}")`; else thumb.textContent = (p.name || '?').trim().charAt(0).toUpperCase();
  const body = el('div');
  body.append(el('div', 'name', p.name || 'This product'));
  if (p.priceCents) body.append(el('div', 'meta', `List price ${money(p.priceCents, p.currency)}`));
  card.append(thumb, body, el('div', 'tag', 'Negotiable'));
  return card;
}

function renderMarket(m) {
  const card = el('div', 'card market');
  const kicker = el('div', 'kicker', `Market check · ${m.provider === 'mock' ? 'sample data' : 'Keenable'}`);
  kicker.append(el('span', 'pill', `${(m.competitors || []).length} sources`));
  const rows = el('div', 'rows');
  (m.competitors || []).forEach((c) => {
    const row = el('div', 'row');
    row.append(el('span', 'seller', c.seller || host(c.url)));
    row.append(el('span', 'amount', c.priceCents != null ? money(c.priceCents, c.currency) : '—'));
    const url = safeUrl(c.url);
    if (url) {
      const a = el('a', null, host(url));
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      row.append(a);
    }
    rows.append(row);
  });
  card.append(kicker, rows);
  if (m.summary) card.append(el('div', 'unit', m.summary));
  if (state.product && state.product.priceCents) {
    const ours = el('div', 'ours');
    ours.append(el('span', null, 'This store'), el('span', null, money(state.product.priceCents, state.product.currency)));
    card.append(ours);
  }
  return card;
}

function fillOffer(card, o) {
  card.replaceChildren();
  const cur = o.currency || (state.product && state.product.currency);
  const qty = o.quantity || 1;
  const list = o.listPriceCents || (state.product && state.product.priceCents) || o.priceCents;
  const kicker = el('div', 'kicker', o.by === 'buyer' ? 'Your offer' : 'Offer from the store');
  if (o.status === 'accepted') kicker.append(el('span', 'pill good', 'Accepted'));
  else if (o.status === 'refused') kicker.append(el('span', 'pill bad', 'Refused'));
  else if (o.status === 'expired') kicker.append(el('span', 'pill', 'Expired'));
  const priceRow = el('div', 'price-row');
  priceRow.append(el('span', 'price', money(o.priceCents, cur)));
  if (list > o.priceCents) priceRow.append(el('span', 'was', money(list, cur)));
  priceRow.append(el('span', 'unit', qty > 1 ? `per unit × ${qty}` : 'per unit'));
  card.append(kicker, priceRow);
  if (list > o.priceCents) {
    const saved = (list - o.priceCents) * qty;
    card.append(el('div', 'save', `You save ${money(saved, cur)} (${Math.round(((list - o.priceCents) / list) * 100)}%)`));
  }
  if (o.concessions && o.concessions.length) {
    const chips = el('div', 'chips');
    o.concessions.forEach((c) => chips.append(el('span', 'chip', typeof c === 'string' ? c : c.label)));
    card.append(chips);
  }
  if (qty > 1) {
    const total = el('div', 'total');
    total.append(el('span', null, `Total for ${qty}`), el('b', null, money(o.priceCents * qty, cur)));
    card.append(total);
  }
  if (o.by === 'buyer') return;

  const actions = el('div', 'actions');
  const accept = el('button', 'btn', 'Accept offer');
  const counter = el('button', 'btn ghost', 'Counteroffer');
  actions.append(accept, counter);
  const form = el('form', 'counter');
  form.hidden = true;
  const field = el('label', 'field');
  const input = el('input');
  input.type = 'number'; input.min = '0.01'; input.step = '0.01'; input.inputMode = 'decimal';
  input.placeholder = 'Your price per unit';
  field.append(el('span', null, (money(0, cur).match(/[^\d.,\s]+/) || [''])[0]), input);
  form.append(field, el('button', 'btn', 'Send'));
  card.append(actions, form);

  accept.onclick = () => send({ kind: 'accept', offerId: o.id, text: `I accept ${money(o.priceCents, cur)}${qty > 1 ? ` per unit for ${qty}` : ''}.` }).catch(() => {});
  counter.onclick = () => { form.hidden = !form.hidden; if (!form.hidden) input.focus(); };
  form.onsubmit = (e) => {
    e.preventDefault();
    const cents = Math.round(parseFloat(input.value) * 100);
    if (!(cents > 0)) return input.focus();
    form.hidden = true;
    send(offerInput(cents, qty)).catch(() => {});
  };
}

function offerInput(priceCents, quantity, message) {
  const cur = state.product && state.product.currency;
  const qty = quantity || (state.offer && state.offer.quantity) || 1;
  return {
    kind: 'offer', priceCents, quantity: qty,
    text: message || `I can offer ${money(priceCents, cur)}${qty > 1 ? ` per unit for ${qty}` : ''}.`
  };
}

function syncOffers() {
  const latest = state.offer && state.offer.id;
  state.offerCards.forEach((card, id) => {
    const o = card.offer;
    const active = id === latest && o.status === 'proposed' && o.by !== 'buyer' && !state.checkout;
    card.classList.toggle('is-active', active);
    card.classList.toggle('is-accepted', o.status === 'accepted');
    card.classList.toggle('is-old', !active && o.status !== 'accepted');
  });
}

function renderCheckout(c) {
  const card = el('div', 'card checkout');
  card.append(el('div', 'kicker', 'Deal agreed'));
  const row = el('div', 'price-row');
  if (c.priceCents != null) {
    row.append(el('span', 'price', money(c.priceCents, c.currency)), el('span', 'unit', 'total, at your negotiated price'));
    card.append(row);
  }
  const url = safeUrl(c.url);
  const a = el('a', 'btn', c.provider === 'mock' ? 'Pay now (mock checkout)' : 'Pay with Creem');
  if (url) { a.href = url; a.target = '_blank'; a.rel = 'noopener'; } else a.setAttribute('disabled', '');
  card.status = el('div', 'pay-status');
  card.append(a, card.status, el('div', 'secure', c.provider === 'mock' ? 'Mock checkout, no real payment' : 'Secure checkout by Creem'));
  return card;
}

function syncPayment() {
  const card = state.checkoutCard;
  if (!card) return;
  const s = state.payment.status;
  card.classList.toggle('is-paid', s === 'paid');
  card.classList.toggle('is-failed', s === 'failed');
  card.status.replaceChildren();
  if (s === 'paid') {
    card.firstChild.textContent = 'Paid';
    card.status.append(el('span', 'tick', '✓'), el('span', null, 'Payment confirmed. Thank you!'));
  } else if (s === 'failed') {
    card.status.append(el('span', null, 'Payment failed. You can try again with the link above.'));
  } else {
    card.status.append(el('span', 'spinner'), el('span', null, 'Waiting for payment confirmation…'));
  }
  scrollDown();
}

// ---- events ----------------------------------------------------------------
// Returns true when the event was new. Safe to call twice with the same event:
// the reply stream and the poll can both deliver it.
function applyEvent(ev) {
  if (!ev || !ev.type) return false;
  if (ev.type === 'typing') { setTyping(!!ev.on); return false; }
  if (ev.type === 'message_delta') {
    if (state.seen.has(ev.messageId)) return false; // the full message already arrived
    let s = state.streams.get(ev.messageId);
    if (!s) {
      setTyping(false);
      s = append(bubble(ev.role || 'seller', ''));
      s.bubble.classList.add('cursor');
      state.streams.set(ev.messageId, s);
    }
    s.bubble.textContent += ev.delta || '';
    scrollDown();
    return false;
  }
  if (ev.seq > state.cursor) state.cursor = ev.seq;
  if (ev.id != null) { if (state.seen.has(ev.id)) return false; state.seen.add(ev.id); }
  if (ev.clientId) {
    if (state.seen.has(ev.clientId)) { state.log.push(ev); return false; } // echo of what we already drew
    state.seen.add(ev.clientId);
  }
  state.log.push(ev);

  switch (ev.type) {
    case 'message': {
      const streamKey = state.streams.has(ev.messageId) ? ev.messageId : ev.id;
      const streamed = state.streams.get(streamKey);
      if (streamed) {
        streamed.bubble.textContent = ev.text;
        streamed.bubble.classList.remove('cursor');
        state.streams.delete(streamKey);
      } else {
        append(bubble(ev.role || 'seller', ev.text));
      }
      if (ev.role === 'seller' && !state.open) setUnread(state.unread + 1);
      break;
    }
    case 'product':
      state.product = ev.product;
      append(renderProduct(ev.product));
      break;
    case 'market':
      state.market = ev.market;
      append(renderMarket(ev.market));
      break;
    case 'offer': {
      const o = ev.offer;
      let card = state.offerCards.get(o.id);
      if (!card) {
        card = el('div', 'card offer');
        state.offerCards.set(o.id, card);
        append(card);
      }
      card.offer = o;
      fillOffer(card, o);
      if (o.by !== 'buyer') state.offer = o;
      syncOffers();
      break;
    }
    case 'checkout':
      state.checkout = ev.checkout;
      if (state.checkoutCard) state.checkoutCard.remove();
      state.checkoutCard = append(renderCheckout(ev.checkout));
      if (state.payment.status === 'none') state.payment = { status: 'pending' };
      syncOffers();
      syncPayment();
      break;
    case 'payment':
      state.payment = { status: ev.status, paidAt: ev.paidAt };
      syncPayment();
      break;
    case 'error':
      showError(ev.message || 'Something went wrong.');
      break;
    default:
      return false;
  }
  toParent({ type: 'event', event: ev });
  return true;
}

// ---- negotiation -----------------------------------------------------------
function start() {
  if (state.started) return state.started;
  const skeleton = [el('div', 'skeleton'), el('div', 'skeleton short')];
  thread.append(...skeleton);
  state.started = state.adapter.start(state.ctx).then((res) => {
    skeleton.forEach((n) => n.remove());
    state.ctx.negotiationId = res.negotiationId;
    if (res.product && !(res.events || []).some((e) => e.type === 'product')) applyEvent({ type: 'product', product: res.product });
    (res.events || []).forEach(applyEvent);
    if (res.product) state.product = res.product;
    state.stop = state.adapter.subscribe(state.ctx, () => state.cursor, applyEvent);
    $('mockTag').hidden = state.adapter.name !== 'mock';
    hideError();
    renderQuick();
  }).catch((err) => {
    skeleton.forEach((n) => n.remove());
    state.started = null;
    showError('Can\'t reach the store right now.', () => start().catch(() => {}));
    throw err;
  });
  return state.started;
}

let chain = Promise.resolve();
// One turn: draws the buyer's message at once, then streams the seller's answer.
// Used by the human composer and by the agent API alike.
function send(input, channel) {
  const run = async () => {
    await start();
    const from = state.log.length;
    const role = channel === 'agent' ? 'buyer_agent' : 'buyer';
    const clientId = uid();
    state.seen.add(clientId);
    append(bubble(role, input.text));
    $('quick').replaceChildren();
    hideError();
    state.busy++;
    setTyping(true);
    syncComposer();
    try {
      await state.adapter.send(state.ctx, { ...input, clientId, channel: channel || 'human' }, applyEvent);
    } catch (err) {
      showError('Message not delivered.', () => send(input, channel).catch(() => {}));
      throw err;
    } finally {
      state.busy--;
      setTyping(false);
      syncComposer();
    }
    return turnResult(state.log.slice(from));
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}

function turnResult(events) {
  const last = (type) => { const e = events.filter((x) => x.type === type).pop(); return e || null; };
  const offer = last('offer');
  const market = last('market');
  return {
    negotiationId: state.ctx.negotiationId,
    reply: events.filter((e) => e.type === 'message' && e.role === 'seller').map((e) => e.text).join('\n'),
    offer: offer ? offer.offer : null,
    market: market ? market.market : null,
    checkout: state.checkout,
    payment: state.payment
  };
}

function snapshot() {
  return {
    negotiationId: state.ctx.negotiationId || null,
    sessionId: state.ctx.sessionId,
    product: state.product,
    offer: state.offer,
    market: state.market,
    checkout: state.checkout,
    payment: state.payment,
    messages: state.log.filter((e) => e.type === 'message').map((e) => ({ role: e.role, text: e.text }))
  };
}

// ---- chrome: open/close, composer, errors ------------------------------------
function setOpen(open) {
  state.open = open;
  document.documentElement.classList.toggle('is-open', open);
  $('panel').hidden = !open;
  $('launcher').setAttribute('aria-label', open ? 'Minimise chat' : 'Open chat');
  try { localStorage.setItem(`nc:${state.cfg.websiteId}:open`, open ? '1' : '0'); } catch { /* storage blocked */ }
  toParent({ type: 'resize', open });
  if (open) {
    setUnread(0);
    start().catch(() => {});
    scrollDown();
    if (!state.cfg.mobile) setTimeout(() => $('input').focus(), 60);
  }
}
function setUnread(n) {
  state.unread = n;
  $('badge').hidden = !n;
  $('badge').textContent = n;
}
function syncComposer() {
  $('send').disabled = state.busy > 0 || !$('input').value.trim();
}
function showError(text, retry) {
  $('bannerText').textContent = text;
  $('bannerRetry').hidden = !retry;
  $('bannerRetry').onclick = () => { hideError(); retry(); };
  $('banner').hidden = false;
}
function hideError() { $('banner').hidden = true; }

function renderQuick() {
  const box = $('quick');
  box.replaceChildren();
  if (state.log.some((e) => e.type === 'message' && e.role !== 'seller') || state.checkout) return;
  ['Can you do a better price?', 'What if I buy 2?', 'I saw it cheaper elsewhere'].forEach((text) => {
    const b = el('button', null, text);
    b.type = 'button';
    b.onclick = () => send({ kind: 'message', text }).catch(() => {});
    box.append(b);
  });
}

$('launcher').onclick = () => setOpen(!state.open);
$('minimise').onclick = () => { $('menu').hidden = true; setOpen(false); };
$('closeBtn').onclick = () => setOpen(false);

// ---- tabs, menu, composer tools ----------------------------------------------
function showTab(name) {
  const connect = name === 'connect';
  $('viewChat').hidden = connect;
  $('viewConnect').hidden = !connect;
  $('tabChat').classList.toggle('is-on', !connect);
  $('tabConnect').classList.toggle('is-on', connect);
  $('tabChat').setAttribute('aria-selected', String(!connect));
  $('tabConnect').setAttribute('aria-selected', String(connect));
  if (connect) renderConnect(); else scrollDown();
}
$('tabChat').onclick = () => showTab('chat');
$('tabConnect').onclick = () => showTab('connect');
$('toolConnect').onclick = () => showTab('connect');
$('home').onclick = () => { showTab('chat'); requestAnimationFrame(() => { thread.scrollTop = 0; }); };
$('toolOffer').onclick = () => {
  const input = $('input');
  if (!input.value.trim()) input.value = 'I can offer € ';
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  syncComposer();
};
$('menuBtn').onclick = (e) => { e.stopPropagation(); $('menu').hidden = !$('menu').hidden; };
document.addEventListener('click', () => { $('menu').hidden = true; });
$('menuNew').onclick = () => {
  if (embedded) return toParent({ type: 'reset_request' }); // widget.js issues a new session, then reloads us
  try { Object.keys(localStorage).filter((k) => /^nc[:-]/.test(k)).forEach((k) => localStorage.removeItem(k)); } catch { /* storage blocked */ }
  location.reload();
};

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = el('textarea');
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  const label = button.textContent;
  button.textContent = 'Copied';
  button.classList.add('done');
  setTimeout(() => { button.textContent = label; button.classList.remove('done'); }, 1400);
}

// AI Connect: how an external agent joins the same negotiation. Static help text
// plus the endpoint of this deployment; it calls nothing.
function renderConnect() {
  const view = $('viewConnect');
  if (view.childElementCount) return;
  const endpoint = `${state.ctx.apiUrl}/mcp`;
  const config = JSON.stringify({ mcpServers: { [state.cfg.websiteId || 'store']: { type: 'http', url: endpoint } } }, null, 2);
  const copyBtn = (text) => { const b = el('button', 'copy', 'Copy'); b.type = 'button'; b.onclick = () => copyText(text, b); return b; };
  const card = (kicker, ...children) => { const c = el('div', 'card'); c.append(el('div', 'kicker', kicker), ...children); return c; };
  const list = (cls, rows) => {
    const ul = el(cls === 'steps' ? 'ol' : 'ul', cls);
    rows.forEach(([code, text]) => {
      const li = el('li');
      if (cls === 'tools') li.append(el('code', null, code), el('span', null, text));
      else { const span = el('span'); span.append(el('b', null, code), ` ${text}`); li.append(span); }
      ul.append(li);
    });
    return ul;
  };

  const endpointRow = el('div', 'endpoint');
  endpointRow.append(el('code', null, endpoint), copyBtn(endpoint));
  const snippet = el('pre', 'snippet', config);
  snippet.append(copyBtn(config));

  const here = el('p');
  here.append('Product on this page: ');
  here.append(el('code', null, state.ctx.productId || 'not detected'));

  view.append(
    el('h2', null, 'Bring your own agent'),
    el('p', null, 'This store negotiates with AI agents too. Your agent talks to the same seller, gets the same prices and the same checkout as this chat.'),
    card('MCP endpoint', endpointRow, el('p', null, 'Add it to your agent\'s MCP configuration:'), snippet),
    card('Tools', list('tools', [
      ['list_products', 'The catalog: ids, names, list prices.'],
      ['start_negotiation', 'Open a negotiation on a product.'],
      ['send_message', 'Offer, counter, ask, or accept.'],
      ['get_negotiation', 'Messages, deal, checkout link, payment status.']
    ]), here),
    card('How a deal closes', list('steps', [
      ['Negotiate.', 'Your agent sends offers; the seller answers with market evidence and counteroffers.'],
      ['Agree.', 'When both sides accept, the store\'s server creates the checkout. checkoutUrl appears in the result.'],
      ['Pay.', 'Open the link. paymentStatus turns to paid once the payment is confirmed.']
    ])),
    card('In the browser (WebMCP)', el('p', null, 'Browser agents can skip the setup: this page registers the same negotiation as WebMCP tools (negotiation_start, negotiation_submit_offer, negotiation_accept_offer…), also available as window.NegotiationChat. What they say shows up in this chat.'))
  );
}
$('input').addEventListener('input', (e) => {
  e.target.style.height = 'auto';
  e.target.style.height = `${Math.min(e.target.scrollHeight, 96)}px`;
  syncComposer();
});
$('input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('composer').requestSubmit(); }
});
$('composer').onsubmit = (e) => {
  e.preventDefault();
  const text = $('input').value.trim();
  if (!text || state.busy) return;
  $('input').value = '';
  $('input').style.height = 'auto';
  syncComposer();
  send({ kind: 'message', text }).catch(() => {});
};

// ---- agent API (called by widget.js on the store page) -----------------------
// An agent that speaks first opens the negotiation as an agent (buyerKind, channel).
const reveal = () => {
  if (!state.started) Object.assign(state.ctx, { buyerKind: 'agent', channel: 'webmcp', buyerLabel: state.ctx.buyerLabel || 'Buyer agent' });
  if (!state.open && state.cfg.openOnAgent !== false) setOpen(true);
};
const rpc = {
  open: () => setOpen(true),
  close: () => setOpen(false),
  toggle: () => setOpen(!state.open),
  getProduct: async () => { await start(); return state.product; },
  startNegotiation: async () => { reveal(); await start(); return snapshot(); },
  sendMessage: (p) => {
    if (!p || !p.text) throw new Error('text is required');
    reveal();
    return send({ kind: 'message', text: String(p.text) }, 'agent');
  },
  submitOffer: (p) => {
    const cents = Math.round(Number(p && p.priceCents));
    if (!(cents > 0)) throw new Error('priceCents must be a positive integer (price per unit, in cents)');
    reveal();
    return send(offerInput(cents, p.quantity, p.message), 'agent');
  },
  acceptOffer: async (p) => {
    await start();
    const o = state.offer;
    if (state.checkout) return turnResult([]);
    reveal();
    // The real API carries offers as chat text, so there may be no offer object to point at.
    if (!o || o.status !== 'proposed') return send({ kind: 'accept', text: 'My user accepts your last offer. Please close the deal.' }, 'agent');
    if (p && p.offerId && p.offerId !== o.id) throw new Error('That offer is no longer the current one');
    return send({ kind: 'accept', offerId: o.id, text: `My user accepts ${money(o.priceCents, o.currency)}${o.quantity > 1 ? ` per unit for ${o.quantity}` : ''}.` }, 'agent');
  },
  getCheckout: () => state.checkout,
  getPaymentStatus: () => state.payment,
  getState: () => snapshot(),
  // widget.js has already issued a new session id; reloading picks it up at init.
  reset: () => { setTimeout(() => location.reload(), 0); return true; }
};

// ---- boot --------------------------------------------------------------------
function init(cfg) {
  if (state.cfg) return;
  state.cfg = cfg;
  state.adapter = createAdapter(cfg.adapter);
  state.ctx = {
    apiUrl: String(cfg.apiUrl || '/api').replace(/\/$/, ''),
    websiteId: cfg.websiteId,
    sessionId: cfg.sessionId,
    productId: cfg.product ? cfg.product.id : null,
    productHint: cfg.product,
    pageUrl: cfg.pageUrl,
    buyerKind: 'human',
    channel: 'widget',
    buyerLabel: cfg.buyerLabel || null,
    negotiationId: cfg.negotiationId || null,
    seen: (id) => state.seen.has(id)
  };
  const brand = cfg.brand || {};
  const root = document.documentElement;
  if (brand.color) {
    root.style.setProperty('--accent', brand.color);
    const probe = el('i'); probe.style.color = brand.color; document.body.append(probe);
    const rgb = (getComputedStyle(probe).color.match(/[\d.]+/g) || [255, 190, 152]).map(Number);
    probe.remove();
    root.style.setProperty('--accent-ink', (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 > 150 ? '#16130f' : '#ffffff');
  }
  const name = brand.name || 'Store';
  $('brandName').textContent = name;
  if (brand.tagline) $('brandSub').textContent = brand.tagline;
  if (brand.placeholder) $('input').placeholder = brand.placeholder;
  const logo = brand.logo && safeUrl(new URL(brand.logo, cfg.pageUrl || location.href).href);
  if (logo) $('brandAvatar').style.backgroundImage = `url("${logo.replace(/"/g, '%22')}")`;
  else $('brandAvatar').textContent = name.trim().charAt(0).toUpperCase();
  // The seller's avatar next to each message: the logo, or the store's initial.
  root.style.setProperty('--brand-initial', JSON.stringify(name.trim().charAt(0).toUpperCase()));
  if (logo) root.style.setProperty('--brand-logo', `url("${logo.replace(/"/g, '%22')}")`);
  $('mockTag').hidden = state.adapter.name !== 'mock';
  root.classList.toggle('mobile', !!cfg.mobile);
  root.classList.toggle('side-left', cfg.side === 'left');
  $('launcher').hidden = false;
  syncComposer();

  let open = cfg.open;
  if (open == null) { try { open = localStorage.getItem(`nc:${cfg.websiteId}:open`) === '1'; } catch { open = false; } }
  if (open) setOpen(true);
}

window.addEventListener('message', async (e) => {
  if (e.source !== window.parent) return;
  const msg = e.data;
  if (!msg || msg.nc !== 1) return;
  if (msg.type === 'init') { parentOrigin = e.origin; init(msg.config); }
  else if (msg.type === 'viewport') { document.documentElement.classList.toggle('mobile', !!msg.mobile); if (state.cfg) state.cfg.mobile = !!msg.mobile; }
  else if (msg.type === 'rpc') {
    try {
      if (!rpc[msg.method]) throw new Error(`Unknown method ${msg.method}`);
      const result = await rpc[msg.method](msg.params || {});
      toParent({ type: 'rpc_result', id: msg.id, result: result === undefined ? null : result });
    } catch (err) {
      toParent({ type: 'rpc_result', id: msg.id, error: (err && err.message) || 'Failed' });
    }
  }
});

if (embedded) {
  toParent({ type: 'ready' });
} else {
  // Opened directly (development): run standalone against the mock.
  init({ websiteId: 'demo', sessionId: 'standalone', adapter: new URLSearchParams(location.search).get('adapter') || 'mock', apiUrl: location.origin + '/api', open: true, pageUrl: location.href });
}
