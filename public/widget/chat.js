// Chat UI. Renders negotiation events; decides nothing about prices.
// All backend traffic goes through an adapter (./adapters): http or mock.
import { createAdapter } from './adapters/index.js';
import { hydrateIcons, icon } from './icons.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
const money = (cents, cur) => {
  try {
    return new Intl.NumberFormat('en-IE', { style: 'currency', currency: cur || 'EUR', minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
  } catch { return `${(cents / 100).toFixed(2)} ${cur || ''}`; }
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
  cfg: null, adapter: null, ctx: null, brand: 'Store', logo: null,
  open: false, expanded: false, started: null, busy: 0,
  product: null, offer: null, checkout: null, payment: { status: 'none' }, market: null,
  log: [], seen: new Set(), cursor: 0, unread: 0, stop: null,
  streams: new Map(), offerCards: new Map(), marketCards: new Map(), checkoutCard: null, typingEl: null
};

// ---- rendering -------------------------------------------------------------
// Now, and again after layout: a frame may not come at once (background tab, late fonts).
function scrollDown() {
  if (!thread.classList.contains('started')) return; // the welcome screen reads from the top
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
function monogram(cls) {
  const m = el('div', `agent-monogram ${cls || ''}`);
  if (state.logo) m.style.backgroundImage = state.logo; else m.textContent = `${state.brand.trim().charAt(0)}.`;
  return m;
}
function setTyping(on) {
  if (on && !state.typingEl) {
    state.typingEl = el('div', 'typing');
    state.typingEl.append(monogram('mini'), el('span', 'shimmer', state.offer ? 'Considering your offer…' : 'Looking into it…'));
    thread.appendChild(state.typingEl);
    scrollDown();
  } else if (!on && state.typingEl) {
    state.typingEl.remove();
    state.typingEl = null;
  }
}
// The welcome copy and starters give way to the conversation once the buyer speaks.
function markStarted(role) {
  thread.classList.add('started');
  if (role === 'buyer_agent') $('dayLabel').textContent = 'Agent-to-agent · Live negotiation';
}

function bubble(role, text) {
  const wrap = el('div', `msg ${role}`);
  const who = { seller: `${state.brand} assistant`, buyer: 'You', buyer_agent: 'Buyer agent' }[role];
  if (who) wrap.append(el('p', 'who', who));
  const b = el('div', 'bubble', text);
  wrap.append(b);
  wrap.bubble = b;
  return wrap;
}

function thumb(p) {
  const t = el('div', 'thumb');
  let img = null;
  try { img = p && p.image && safeUrl(new URL(p.image, state.cfg.pageUrl || location.href).href); } catch { /* bad url */ }
  if (img) t.style.backgroundImage = `url("${img.replace(/"/g, '%22')}")`;
  else t.textContent = ((p && p.name) || '?').trim().charAt(0).toUpperCase();
  return t;
}

function renderProduct(p) {
  const card = el('div', 'product-card');
  const body = el('div', 'body');
  body.append(el('p', 'name', p.name || 'This product'));
  if (p.description) body.append(el('p', 'desc', p.description));
  if (p.priceCents) {
    const price = el('p', 'price', money(p.priceCents, p.currency));
    price.append(el('span', null, 'Price negotiable'));
    body.append(price);
  }
  card.append(thumb(p), body);
  return card;
}

function fillMarket(card, m) {
  const rows = m.competitors || [];
  const researching = m.status === 'researching';
  const brief = m.status === 'brief';
  const failed = m.status === 'not_found' || m.status === 'failed';
  card.classList.toggle('activity-card', !!m.status);
  card.dataset.status = m.status || '';
  card.replaceChildren();

  const head = el('div', 'research-head');
  const title = el('div', 'title');
  title.append(icon('globe', 16), el('span', null,
    brief ? 'Market brief used' : m.status ? (researching ? 'Researching with Keenable' : 'Keenable research') : 'Market intelligence'
  ));
  const badge = el('span', 'state');
  if (researching) {
    const spinner = icon('loader-circle', 12);
    spinner.classList.add('spin');
    badge.append(spinner, 'Running');
  } else if (failed) {
    badge.append('Unverified');
  } else {
    badge.append(icon('check', 12), `${rows.length} ${brief ? 'price' : 'source'}${rows.length === 1 ? '' : 's'}`);
  }
  head.append(title, badge);
  card.append(head);

  if (m.status && !brief) {
    card.append(el('p', 'research-by', 'Seller agent is checking: competitor claim'));
    if (m.query) {
      const query = el('p', 'research-query');
      query.append(el('span', null, m.operation === 'fetch' ? 'Source URL' : 'Search query'), el('strong', null, m.query));
      card.append(query);
    }
    const claim = [m.competitorName, m.claimedPriceCents != null ? money(m.claimedPriceCents, 'EUR') : null].filter(Boolean).join(' · ');
    if (claim) card.append(el('p', 'research-by', `Buyer claim: ${claim}`));
  } else if (brief) {
    const prices = rows.map((row) => row.priceCents).filter(Number.isFinite);
    let summary = 'The cached Keenable brief has no verified prices.';
    if (prices.length) {
      const low = Math.min(...prices);
      const high = Math.max(...prices);
      const range = low === high ? money(low, 'EUR') : `${money(low, 'EUR')}–${money(high, 'EUR')}`;
      summary = `Cached Keenable prices · ${range}`;
    }
    card.append(el('p', 'research-by', summary));
  } else {
    const by = el('div', 'research-by');
    if (m.provider === 'mock') by.textContent = 'Sample data · mock adapter';
    else by.append('Powered by ', el('b', null, 'Keenable'), ' · live web prices');
    card.append(by);
  }

  if (failed) {
    const note = el('p', 'research-note');
    note.append(el('strong', null, 'Could not verify this price'));
    if (m.reason) note.append(el('span', null, m.reason));
    card.append(note);
  }
  rows.forEach((c) => {
    const url = safeUrl(c.url);
    const row = el(url ? 'a' : 'div', 'market-row');
    if (url) { row.href = url; row.target = '_blank'; row.rel = 'noopener noreferrer'; }
    const left = el('div');
    const name = el('p', 'name', c.seller || host(c.url));
    if (url) name.append(icon('arrow-up-right', 12));
    left.append(name);
    const domain = url ? host(url) : null;
    const sourceName = (c.seller || '').toLowerCase().replace(/^www\./, '');
    const detail = m.status && domain ? (domain === sourceName ? null : domain) : c.title;
    if (detail) left.append(el('p', 'what', detail));
    row.append(left, el('span', 'amount', c.priceCents != null ? money(c.priceCents, c.currency) : '—'));
    card.append(row);
  });

  if (!m.status) {
    const note = m.summary || (state.product && state.product.priceCents
      ? `This store's list price is ${money(state.product.priceCents, state.product.currency)}.` : '');
    if (note) card.append(el('div', 'research-note', note));
  }
}

function fillOffer(card, o) {
  card.replaceChildren();
  const cur = o.currency || (state.product && state.product.currency);
  const qty = o.quantity || 1;
  const list = o.listPriceCents || (state.product && state.product.priceCents) || o.priceCents;
  const accepted = o.status === 'accepted';
  const head = el('div', 'offer-head');
  head.append(el('p', null,
    o.by === 'buyer' ? 'Your offer'
      : accepted ? 'Agreed. This price is yours.'
        : o.status === 'refused' ? 'This offer was declined.'
          : o.status === 'expired' ? 'This offer has expired.'
            : 'Your personalised offer.'));
  if (accepted) head.append(el('span', 'offer-badge good', 'Accepted'));
  else if (list > o.priceCents) head.append(el('span', 'offer-badge', `−${Math.round(((list - o.priceCents) / list) * 100)}%`));
  card.append(head);
  if (state.product && state.product.name) card.append(el('p', 'offer-product', state.product.name));
  const price = el('div', 'offer-price');
  price.append(el('span', 'now', money(o.priceCents, cur)));
  if (list > o.priceCents) {
    price.append(el('span', 'was', money(list, cur)), el('span', 'save', `You save ${money((list - o.priceCents) * qty, cur)}`));
  }
  card.append(price);
  const lines = el('div', 'offer-lines');
  if (qty > 1) lines.append(el('div', null, `Per unit × ${qty} · Total ${money(o.priceCents * qty, cur)}`));
  (o.concessions || []).forEach((c) => {
    const line = el('div');
    line.append(icon('check', 12), typeof c === 'string' ? c : c.label);
    lines.append(line);
  });
  if (lines.childElementCount) card.append(lines);
  if (o.by === 'buyer') return;

  const actions = el('div', 'offer-actions');
  const accept = el('button', 'btn', 'Accept offer');
  accept.append(icon('check', 12));
  const counter = el('button', 'btn outline', 'Make a counteroffer');
  actions.append(accept, counter);
  const form = el('form', 'counter');
  form.hidden = true;
  const field = el('label', 'field');
  const input = el('input');
  input.type = 'number'; input.min = '0.01'; input.step = '0.01'; input.inputMode = 'decimal';
  input.placeholder = 'Your price per unit';
  field.append(el('span', null, (money(100, cur).match(/[^\d.,\s]+/) || [''])[0]), input);
  form.append(field, el('button', 'btn', 'Send'));
  card.append(actions, form, el('p', 'offer-foot', 'Personalised price · No commitment until checkout'));

  accept.onclick = () => send(acceptOfferInput(o)).catch(() => {});
  counter.onclick = () => { form.hidden = !form.hidden; if (!form.hidden) input.focus(); scrollDown(); };
  form.onsubmit = (e) => {
    e.preventDefault();
    const cents = Math.round(parseFloat(input.value) * 100);
    if (!(cents > 0)) return input.focus();
    form.hidden = true;
    send(offerInput(cents, qty)).catch(() => {});
  };
}

function acceptOfferInput(offer) {
  const price = (offer.priceCents / 100).toFixed(2);
  const quantity = offer.quantity || 1;
  return { kind: 'accept', offerId: offer.id, text: `I accept €${price} per unit for ${quantity} units.` };
}

function offerInput(priceCents, quantity, message) {
  const cur = state.product && state.product.currency;
  const qty = quantity || (state.offer && state.offer.quantity) || 1;
  return {
    kind: 'offer', priceCents, quantity: qty,
    text: message || `Could you do ${money(priceCents, cur)}${qty > 1 ? ` each for ${qty}` : ''}?`
  };
}

function syncOffers() {
  const latest = state.offer && state.offer.id;
  state.offerCards.forEach((card, id) => {
    const o = card.offer;
    const active = id === latest && o.status === 'proposed' && o.by !== 'buyer' && !state.checkout;
    card.classList.toggle('is-active', active);
    card.classList.toggle('is-old', !active && o.status !== 'accepted');
  });
}

// The checkout card has two faces: the sealed deal with the pay link, and the receipt.
function syncPayment() {
  const card = state.checkoutCard;
  const c = state.checkout;
  if (!card || !c) return;
  card.replaceChildren();
  const status = state.payment.status;
  const deal = state.offer && state.offer.status === 'accepted' ? state.offer : null;
  const qty = deal ? deal.quantity || 1 : 1;
  const name = (state.product && state.product.name) || 'Your order';
  const mock = c.provider === 'mock';

  if (status === 'paid') {
    card.className = 'paid-card';
    const seal = el('div', 'seal');
    seal.append(icon('check-check', 20));
    card.append(seal, el('h3', null, 'Payment successful.'), el('p', 'line', state.payment.receipt || 'Your negotiated price is confirmed.'));
    if (c.priceCents != null) card.append(el('p', 'amount', money(c.priceCents, c.currency)));
    card.append(
      el('p', 'small', `${name}${qty > 1 ? ` · Qty ${qty}` : ''}`),
      el('p', 'small', mock ? 'Mock checkout · simulated payment' : 'Payment confirmed by Creem'),
      el('p', 'thanks', `Thank you for your order with ${state.brand}.`)
    );
    const again = el('button', 'btn outline wide', 'Start a new conversation');
    again.onclick = newConversation;
    card.append(again);
    scrollDown();
    return;
  }

  card.className = 'research-card checkout-card';
  const head = el('div', 'checkout-head');
  head.append(el('h3', null, 'Your deal, sealed.'), icon('lock-keyhole', 16));
  const item = el('div', 'checkout-item');
  const text = el('div');
  text.style.minWidth = '0';
  text.append(el('p', 'name', name), el('p', 'meta', `Qty ${qty}${deal ? ` · ${money(deal.priceCents, c.currency)} each` : ''}`), el('p', 'applied', 'Personalised price applied'));
  item.append(thumb(state.product), text);
  card.append(head, item);
  if (c.priceCents != null) {
    const total = el('div', 'checkout-total');
    total.append(el('span', null, 'Total'), el('strong', null, money(c.priceCents, c.currency)));
    card.append(total);
  }
  const url = safeUrl(c.url);
  const pay = el('a', 'btn wide', status === 'failed' ? 'Try the payment again' : 'Accept & Pay');
  pay.append(icon('arrow-up-right', 12));
  if (url) { pay.href = url; pay.target = '_blank'; pay.rel = 'noopener'; } else pay.setAttribute('disabled', '');
  const wait = el('div', `pay-wait${status === 'failed' ? ' failed' : ''}`);
  if (status === 'failed') wait.append('The payment did not go through.');
  else if (!url) wait.append('Your price is agreed. The payment link is being prepared…');
  else { const spinner = icon('loader-circle', 16); spinner.classList.add('spin'); wait.append(spinner, 'Awaiting payment confirmation…'); }
  const secured = el('p', 'secured');
  if (mock) secured.textContent = 'Mock checkout · no real payment';
  else secured.append('Secured by ', el('b', null, 'CREEM'));
  card.append(pay, wait, secured);
  scrollDown();
}

// ---- events ----------------------------------------------------------------
// Returns true when the event was new. Safe to call twice with the same event:
// the reply stream and the poll can both deliver it.
function applyEvent(ev) {
  if (!ev || !ev.type) return false;
  if (ev.type === 'market' && ev.market.status === 'researching') {
    const card = state.marketCards.get(ev.market.id);
    // A GET response can return an earlier snapshot after the POST completed.
    if (card && card.dataset.status !== 'researching') return false;
  }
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
      if (ev.role === 'buyer' || ev.role === 'buyer_agent') markStarted(ev.role);
      if (ev.role === 'seller' && !state.open) setUnread(state.unread + 1);
      break;
    }
    case 'product':
      state.product = ev.product;
      $('welcomeProduct').replaceChildren(renderProduct(ev.product));
      break;
    case 'market': {
      const market = ev.market;
      let card = state.marketCards.get(market.id);
      state.market = market;
      if (card) {
        fillMarket(card, market);
        scrollDown();
      } else {
        card = el('div', 'research-card');
        fillMarket(card, market);
        if (market.id) state.marketCards.set(market.id, card);
        append(card);
      }
      break;
    }
    case 'seller_step':
      if (ev.step === 'price_guard') {
        const step = el('p', 'seller-step');
        step.append(icon('shield-check', 12), 'Seller agent is checking: price guard');
        append(step);
      }
      break;
    case 'offer': {
      const o = ev.offer;
      let card = state.offerCards.get(o.id);
      if (!card) {
        card = el('div', 'offer-card');
        state.offerCards.set(o.id, card);
        append(card);
      }
      card.offer = o;
      if (o.by !== 'buyer') state.offer = o;
      fillOffer(card, o);
      syncOffers();
      if (state.checkoutCard) syncPayment();
      break;
    }
    case 'checkout':
      state.checkout = ev.checkout;
      if (state.checkoutCard) state.checkoutCard.remove();
      state.checkoutCard = append(el('div'));
      if (state.payment.status === 'none') state.payment = { status: 'pending' };
      syncOffers();
      syncPayment();
      break;
    case 'payment':
      state.payment = { status: ev.status, paidAt: ev.paidAt, receipt: ev.receipt };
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
  const skeleton = el('div', 'skeleton');
  $('welcomeProduct').replaceChildren(skeleton);
  state.started = state.adapter.start(state.ctx).then((res) => {
    skeleton.remove();
    state.ctx.negotiationId = res.negotiationId;
    if (res.product && !(res.events || []).some((e) => e.type === 'product')) applyEvent({ type: 'product', product: res.product });
    (res.events || []).forEach(applyEvent);
    if (res.product) state.product = res.product;
    state.stop = state.adapter.subscribe(state.ctx, () => state.cursor, applyEvent);
    $('mockTag').hidden = state.adapter.name !== 'mock';
    hideError();
  }).catch((err) => {
    skeleton.remove();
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
    markStarted(role);
    append(bubble(role, input.text));
    hideError();
    state.busy++;
    setTyping(true);
    syncComposer();
    try {
      await state.adapter.send(state.ctx, { ...input, clientId, channel: channel || 'human' }, applyEvent);
    } catch (err) {
      showError((err && err.code === 'internal' && err.message) || 'Message not delivered.', () => send(input, channel).catch(() => {}));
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
function announceSize() { toParent({ type: 'resize', open: state.open, expanded: state.expanded }); }
function setOpen(open) {
  state.open = open;
  document.documentElement.classList.toggle('is-open', open);
  $('panel').hidden = !open;
  $('launcher').setAttribute('aria-label', open ? 'Close negotiation chat' : 'Open negotiation chat');
  try { localStorage.setItem(`nc:${state.cfg.websiteId}:open`, open ? '1' : '0'); } catch { /* storage blocked */ }
  announceSize();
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
function newConversation() {
  if (embedded) return toParent({ type: 'reset_request' }); // widget.js issues a new session, then reloads us
  try { Object.keys(localStorage).filter((k) => /^nc[:-]/.test(k)).forEach((k) => localStorage.removeItem(k)); } catch { /* storage blocked */ }
  location.reload();
}

function renderStarters() {
  const box = $('quick');
  box.replaceChildren();
  // Merchant-configurable: `starters` in the widget config replaces these.
  const custom = Array.isArray(state.cfg.starters) ? state.cfg.starters.filter((t) => typeof t === 'string' && t.trim()).slice(0, 4) : [];
  (custom.length ? custom : ['Can I get a better price?', 'Compare competitor prices.', 'Do you offer volume discounts?']).forEach((text) => {
    const b = el('button', 'starter', text);
    b.type = 'button';
    b.append(icon('arrow-right', 12));
    b.onclick = () => send({ kind: 'message', text }).catch(() => {});
    box.append(b);
  });
  const connect = el('button', 'starter');
  connect.type = 'button';
  const label = el('span');
  label.append(icon('bot', 14), 'Connect my AI agent.');
  connect.append(label, icon('arrow-right', 12));
  connect.onclick = () => showTab('connect');
  box.append(connect);
}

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

// AI Connect: how an external agent joins the same negotiation. Help text plus
// the endpoint of this deployment; it calls nothing itself.
function renderConnect() {
  const view = $('viewConnect');
  if (view.childElementCount) return;
  const endpoint = `${state.ctx.apiUrl}/mcp`;
  const key = (state.brand || 'store').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'store';
  const config = JSON.stringify({ mcpServers: { [key]: { type: 'http', url: endpoint } } }, null, 2);
  const copied = el('p', 'copied');
  copied.setAttribute('role', 'status');
  copied.hidden = true;
  const copyBtn = (value, what) => {
    const b = el('button', 'btn-ghost icon-xs');
    b.type = 'button';
    b.title = `Copy ${what}`;
    b.setAttribute('aria-label', `Copy ${what}`);
    b.append(icon('copy', 14));
    b.onclick = async () => {
      try {
        await navigator.clipboard.writeText(value);
        copied.textContent = `${what.charAt(0).toUpperCase()}${what.slice(1)} copied.`;
        b.replaceChildren(icon('check', 14));
        setTimeout(() => b.replaceChildren(icon('copy', 14)), 1600);
      } catch {
        copied.textContent = 'Copy unavailable. Select and copy the text manually.';
      }
      copied.hidden = false;
    };
    return b;
  };

  const tile = el('div', 'plug-tile');
  tile.append(icon('plug', 20));
  const title = el('h2');
  title.append('Bring your own', el('br'), 'AI agent.');
  const status = el('div', 'conn-status');
  const kind = el('span');
  kind.append(el('i', 'dot'), 'Streamable HTTP');
  status.append(el('span', null, 'MCP connection'), kind);

  const endpointLabel = el('p', 'label');
  endpointLabel.append(el('span', null, 'MCP endpoint'));
  const endpointRow = el('div', 'endpoint');
  const field = el('input');
  field.readOnly = true;
  field.value = endpoint;
  field.setAttribute('aria-label', 'MCP endpoint');
  field.onfocus = () => field.select();
  endpointRow.append(field, copyBtn(endpoint, 'endpoint'));

  const configLabel = el('p', 'label');
  const configTitle = el('span');
  configTitle.append(icon('terminal', 12), 'Agent configuration');
  configLabel.append(configTitle, copyBtn(config, 'configuration'));

  const toolsLabel = el('p', 'label');
  toolsLabel.append(el('span', null, 'Available tools'));
  const chips = el('div', 'tool-chips');
  ['list_products', 'start_negotiation', 'send_message', 'get_negotiation', 'get_checkout_link', 'get_order_status']
    .forEach((t) => chips.append(el('code', null, t)));

  view.append(
    tile, title,
    el('p', 'lead', 'Your personal assistant. Our best available deal. Connect through MCP and let your agent negotiate on your behalf, with the same seller and the same checkout as this chat.'),
    status, endpointLabel, endpointRow, configLabel, el('pre', 'config-code', config), copied, toolsLabel, chips,
    el('p', 'note', 'WebMCP lets compatible browser agents discover the same negotiation directly on this page, as tools registered by the widget and as window.NegotiationChat. What an agent says appears in this chat.')
  );
  // Only where the host page has a buyer agent to run (the demo store).
  if (state.cfg.agentDemo) {
    const demo = el('button', 'btn lavender wide');
    demo.type = 'button';
    demo.append(icon('bot', 16), 'Preview agent negotiation', icon('arrow-right', 16));
    demo.onclick = () => { showTab('chat'); toParent({ type: 'event', event: { type: 'agent_demo' } }); };
    view.append(demo, el('p', 'under', 'Runs the demo buyer agent against this store'));
  }
}

$('launcher').onclick = () => setOpen(!state.open);
$('minimise').onclick = () => { $('menu').hidden = true; setOpen(false); };
$('closeBtn').onclick = () => setOpen(false);
$('expand').onclick = () => {
  state.expanded = !state.expanded;
  $('expand').replaceChildren(icon(state.expanded ? 'minimize-2' : 'maximize-2', 14));
  $('expand').title = state.expanded ? 'Restore size' : 'Expand chat';
  announceSize();
};
$('tabChat').onclick = () => showTab('chat');
$('tabConnect').onclick = () => showTab('connect');
$('menuConnect').onclick = () => showTab('connect');
$('home').onclick = () => { showTab('chat'); requestAnimationFrame(() => { thread.scrollTop = 0; }); };
$('menuBtn').onclick = (e) => { e.stopPropagation(); $('menu').hidden = !$('menu').hidden; };
document.addEventListener('click', () => { $('menu').hidden = true; });
$('menuNew').onclick = newConversation;
$('input').addEventListener('input', (e) => {
  e.target.style.height = 'auto';
  e.target.style.height = `${Math.min(e.target.scrollHeight, 110)}px`;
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
const asAgent = () => {
  if (!state.started) Object.assign(state.ctx, { buyerKind: 'agent', channel: 'webmcp', buyerLabel: state.ctx.buyerLabel || 'Buyer agent' });
};
const reveal = () => {
  asAgent();
  if (!state.open && state.cfg.openOnAgent !== false) setOpen(true);
  showTab('chat');
};
const rpc = {
  open: () => setOpen(true),
  close: () => setOpen(false),
  toggle: () => setOpen(!state.open),
  // Reading the product opens the negotiation, so it must already count as the agent's.
  getProduct: async () => { asAgent(); await start(); return state.product; },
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
    if (!o || o.status !== 'proposed' || o.by !== 'seller') throw new Error('There is no current seller offer to accept');
    if (p && p.offerId && p.offerId !== o.id) throw new Error('That offer is no longer the current one');
    return send(acceptOfferInput(o), 'agent');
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
    negotiationToken: cfg.negotiationToken || null,
    seen: (id) => state.seen.has(id)
  };
  const brand = cfg.brand || {};
  const root = document.documentElement;
  if (brand.color) {
    // One brand colour in, the pair the design needs out: the fill, and a dark ink of the same hue.
    root.style.setProperty('--lavender', brand.color);
    root.style.setProperty('--lavender-foreground', `color-mix(in oklch, ${brand.color} 35%, black)`);
  }
  state.brand = brand.name || 'Store';
  $('brandName').textContent = state.brand;
  if (brand.tagline) $('brandSub').textContent = brand.tagline;
  if (brand.placeholder) $('input').placeholder = brand.placeholder;
  let logo = null;
  try { logo = brand.logo && safeUrl(new URL(brand.logo, cfg.pageUrl || location.href).href); } catch { /* bad url */ }
  if (logo) state.logo = `url("${logo.replace(/"/g, '%22')}")`;
  $('brandAvatar').replaceWith(Object.assign(monogram(), { id: 'brandAvatar' }));
  $('panel').setAttribute('aria-label', `${state.brand} negotiation assistant`);
  $('mockTag').hidden = state.adapter.name !== 'mock';
  root.classList.toggle('mobile', !!cfg.mobile);
  root.classList.toggle('side-left', cfg.side === 'left');
  hydrateIcons();
  renderStarters();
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
