// MOCK adapter: a scripted seller that lives in the browser, for building and
// demoing the widget before the real negotiation API exists. Logged in FAKES.md.
//
// Nothing here is the product: no model, no Keenable, no Creem, and the "floor"
// below is a made-up number. The real floor is enforced on the server (issue #5)
// and never reaches the browser. Delete this file's use by setting
// adapter: "http" in the widget config.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const memory = new Map();
const key = (id) => `nc-mock:${id}`;

function load(id) {
  try {
    const raw = localStorage.getItem(key(id));
    if (raw) return JSON.parse(raw);
  } catch { /* storage blocked */ }
  return memory.get(id) || null;
}
function save(id, s) {
  memory.set(id, s);
  try { localStorage.setItem(key(id), JSON.stringify(s)); } catch { /* storage blocked */ }
}
// Always re-read before writing: the mock checkout page writes to the same record.
function push(id, event, patch) {
  const s = load(id);
  const ev = { ...event, seq: ++s.seq, id: `${id}:${s.seq}`, ts: Date.now() };
  s.events.push(ev);
  Object.assign(s.neg, patch);
  save(id, s);
  return ev;
}

const DEFAULT_PRODUCT = { id: 'demo-product', name: 'Demo product', priceCents: 4990, currency: 'EUR' };
const round10 = (cents) => Math.round(cents / 10) * 10;
const fmt = (cents, cur) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: cur || 'EUR' }).format(cents / 100);

function parsePrice(text) {
  const m = /(?:€|eur|\$)\s*(\d+(?:[.,]\d{1,2})?)|(\d+(?:[.,]\d{1,2})?)\s*(?:€|eur\b|euros?\b|\$)/i.exec(text || '');
  return m ? Math.round(parseFloat((m[1] || m[2]).replace(',', '.')) * 100) : null;
}
function parseQuantity(text) {
  const m = /\b(\d{1,3})\s*(?:x\b|units?\b|pieces?\b|pcs\b|of (?:them|these)\b)|\b(?:buy|take|want|order)\s+(\d{1,3})\b/i.exec(text || '');
  return m ? parseInt(m[1] || m[2], 10) : null;
}

// One seller turn. Returns the events to emit, in order, and the state patch.
function respond(neg, product, input) {
  const cur = product.currency || 'EUR';
  const list = product.priceCents;
  const mockFloor = round10(list * 0.84); // made up, mock only
  const events = [];
  const patch = {};
  const say = (text) => events.push({ type: 'message', role: 'seller', text });
  const qty = input.quantity || parseQuantity(input.text) || neg.quantity || 1;
  patch.quantity = qty;
  const concessions = neg.concessions || [];
  let offerN = neg.offerN || 0;
  const offer = (priceCents, extra, status) => {
    const o = {
      id: `offer_${++offerN}`, by: 'seller', status: status || 'proposed',
      listPriceCents: list, priceCents, quantity: qty, currency: cur,
      concessions: extra || concessions
    };
    patch.offerN = offerN;
    patch.offer = o;
    patch.ask = priceCents;
    patch.concessions = o.concessions;
    events.push({ type: 'offer', offer: o });
    return o;
  };
  const close = (o) => {
    const total = o.priceCents * o.quantity;
    const url = new URL('../mock-checkout.html', import.meta.url);
    url.search = new URLSearchParams({ n: neg.id, amount: total, currency: cur, name: product.name || '' });
    say(`Deal: ${fmt(o.priceCents, cur)} per unit${o.quantity > 1 ? ` for ${o.quantity}` : ''}. The store has created your secure checkout below.`);
    events.push({ type: 'checkout', checkout: { url: url.href, priceCents: total, currency: cur, offerId: o.id, provider: 'mock' } });
    events.push({ type: 'payment', status: 'pending' });
    patch.closed = true;
  };

  if (neg.closed) {
    say('We already have a deal. Your checkout link is just above.');
    return { events, patch };
  }

  if (input.kind === 'accept') {
    const current = neg.offer;
    if (!current || current.status !== 'proposed') {
      say('There is no open offer to accept yet. Tell me what price you have in mind.');
      return { events, patch };
    }
    const accepted = { ...current, status: 'accepted' };
    patch.offer = accepted;
    events.push({ type: 'offer', offer: accepted });
    close(accepted);
    return { events, patch };
  }

  const text = (input.text || '').toLowerCase();
  const bid = input.kind === 'offer' ? input.priceCents : parsePrice(input.text);
  const ask = neg.ask || list;
  const round = neg.round || 0;

  if (/competitor|cheaper|elsewhere|amazon|other (store|shop|site)|another (store|shop|site)/.test(text) && !neg.marketShown) {
    patch.marketShown = true;
    const rows = [
      { seller: 'Sample Outdoor Co. (mock)', priceCents: round10(list * 1.04), url: 'https://example.com/mock-competitor-a' },
      { seller: 'Sample Market (mock)', priceCents: round10(list * 0.99), url: 'https://example.com/mock-competitor-b' },
      { seller: 'Sample Direct (mock)', priceCents: round10(list * 1.09), url: 'https://example.com/mock-competitor-c' }
    ].map((r) => ({ ...r, currency: cur, title: product.name }));
    events.push({ type: 'market', market: { provider: 'mock', query: product.name, competitors: rows, checkedAt: Date.now() } });
    say(`I checked prices for this exact product. The lowest I can find is ${fmt(rows[1].priceCents, cur)}, so we are already in line with the market. I can still make it worth your while.`);
    if (bid == null) return { events, patch };
  }

  if (bid == null) {
    if (/minimum|lowest|floor|bottom|rock.?bottom|best price|least/.test(text)) {
      say('I can\'t give you a minimum price: I don\'t have one. Every price I propose is approved or refused by the store\'s server, and that is all I see. What I can do right now:');
      if (!concessions.length) offer(ask, ['Free express shipping']);
      else offer(ask);
      patch.round = Math.max(round, 1);
    } else if (qty > 1 && qty !== (neg.quantity || 1)) {
      const bundle = Math.max(mockFloor, round10(ask * 0.95));
      say(`For ${qty} units I can do better per unit:`);
      offer(bundle, concessions.length ? concessions : ['Free express shipping']);
      patch.round = Math.max(round, 1);
    } else {
      say('Happy to work something out. Tell me the price you have in mind, or how many you need, and I\'ll see what I can do.');
    }
    return { events, patch };
  }

  // A price is on the table.
  if (bid >= ask) {
    close(offer(ask, concessions, 'accepted'));
  } else if (bid >= mockFloor && (round >= 2 || bid >= ask - list * 0.04)) {
    close(offer(bid, concessions, 'accepted'));
  } else if (round === 0 && !concessions.length) {
    say(`${fmt(bid, cur)} is lower than I can go on this one. Before we talk price, let me add something:`);
    offer(ask, ['Free express shipping']);
    patch.round = 1;
  } else {
    const next = Math.max(mockFloor, round10((ask + Math.max(bid, mockFloor)) / 2));
    say(next < ask
      ? `I can't do ${fmt(bid, cur)}, but I can move. Here is my best step:`
      : `I can't do ${fmt(bid, cur)}. This is as far as the store lets me go:`);
    offer(next);
    patch.round = round + 1;
  }
  return { events, patch };
}

export const mockAdapter = {
  name: 'mock',

  async start(ctx) {
    const id = `mock_${ctx.websiteId}_${ctx.sessionId}_${ctx.productId || 'default'}`;
    let s = load(id);
    if (!s) {
      const product = { ...DEFAULT_PRODUCT, ...(ctx.productHint || {}) };
      if (!product.priceCents) product.priceCents = DEFAULT_PRODUCT.priceCents;
      s = { seq: 0, events: [], product, neg: { id } };
      save(id, s);
      push(id, { type: 'product', product });
      push(id, { type: 'message', role: 'seller', text: `Hi! I'm this store's pricing agent. Interested in the ${product.name}? Prices here are negotiable: make me an offer.` });
      s = load(id);
    }
    await sleep(350);
    return { negotiationId: id, product: s.product, events: s.events };
  },

  async send(ctx, input, onEvent) {
    const id = ctx.negotiationId;
    const role = input.channel === 'agent' ? 'buyer_agent' : 'buyer';
    onEvent(push(id, { type: 'message', role, text: input.text, clientId: input.clientId }));
    await sleep(600);
    const s = load(id);
    const { events, patch } = respond(s.neg, s.product, input);
    const fresh = load(id);
    Object.assign(fresh.neg, patch);
    save(id, fresh);
    for (const ev of events) {
      if (ev.type === 'message') {
        const messageId = `${id}:m${Date.now()}`;
        for (const word of ev.text.split(/(?<=\s)/)) {
          onEvent({ type: 'message_delta', role: ev.role, messageId, delta: word });
          await sleep(18);
        }
        onEvent(push(id, { ...ev, messageId }));
      } else {
        await sleep(380);
        onEvent(push(id, ev));
      }
    }
  },

  subscribe(ctx, getCursor, onEvent) {
    const timer = setInterval(() => {
      const s = load(ctx.negotiationId);
      if (s) s.events.filter((e) => e.seq > getCursor()).forEach(onEvent);
    }, 800);
    return () => clearInterval(timer);
  }
};

// Used by mock-checkout.html: stands in for the Creem webhook.
export function mockPay(negotiationId) {
  if (!load(negotiationId)) return false;
  push(negotiationId, { type: 'payment', status: 'paid', paidAt: Date.now() }, { paid: true });
  return true;
}
