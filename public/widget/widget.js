/*!
 * Negotiation chat loader (issue #6 / #7).
 *
 * Install on any store page:
 *   <script>window.NegotiationChatConfig = { websiteId: "merchant_123" };</script>
 *   <script src="https://our-platform.com/widget/widget.js" async></script>
 * or, shorter:
 *   <script src="https://our-platform.com/widget/widget.js" data-product-id="prod_…" async></script>
 *
 * The whole UI lives in an iframe served from the platform origin, so store CSS
 * and JS cannot collide with it. This file only: creates the iframe, detects the
 * product on the page, keeps the session id, and exposes the same negotiation to
 * external agents (window.NegotiationChat + WebMCP tools).
 *
 * Config: see docs/widget.md.
 */
(function () {
  'use strict';
  if (window.NegotiationChat && window.NegotiationChat.__nc) return;

  var cfg = window.NegotiationChatConfig || {};
  var script = document.currentScript;
  // Folder this script is served from: the chat UI (index.html) sits next to it.
  var base = cfg.widgetUrl || (script && script.src ? new URL('.', script.src).href : location.origin + '/widget/');
  var frameUrl = new URL('index.html', base);
  var frameOrigin = frameUrl.origin;
  var attr = function (name) { return (script && script.getAttribute('data-' + name)) || undefined; };
  var websiteId = cfg.websiteId || attr('website-id') || 'demo';
  if (!cfg.product && attr('product-id')) cfg.product = { id: attr('product-id') };

  // ---- session -----------------------------------------------------------
  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, value);
    } catch { /* storage blocked: session lasts for this page only */ }
    return value;
  }
  function uuid() {
    return window.crypto && crypto.randomUUID
      ? crypto.randomUUID()
      : 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
          var r = (Math.random() * 16) | 0;
          return (c === 'x' ? r : (r & 3) | 8).toString(16);
        });
  }
  var sessionKey = 'nc:' + websiteId + ':session';
  var sessionId = cfg.sessionId || store(sessionKey) || store(sessionKey, uuid());

  // ---- product context ---------------------------------------------------
  // Only a hint for the backend, which stays the source of truth for prices.
  function toCents(v) {
    var n = parseFloat(String(v).replace(',', '.'));
    return isFinite(n) ? Math.round(n * 100) : undefined;
  }
  function detectProduct() {
    if (cfg.product) return cfg.product;
    var p = null;
    var blocks = document.querySelectorAll('script[type="application/ld+json"]');
    for (var i = 0; i < blocks.length && !p; i++) {
      try {
        var data = JSON.parse(blocks[i].textContent);
        var nodes = [].concat(data['@graph'] || data);
        for (var j = 0; j < nodes.length && !p; j++) {
          var n = nodes[j];
          if (!n || [].concat(n['@type']).indexOf('Product') < 0) continue;
          var offer = [].concat(n.offers || [])[0] || {};
          var img = [].concat(n.image || [])[0];
          p = {
            id: String(n.sku || n.productID || n['@id'] || n.name),
            name: n.name,
            image: typeof img === 'string' ? img : img && img.url,
            priceCents: offer.price != null ? toCents(offer.price) : undefined,
            currency: offer.priceCurrency,
            url: n.url
          };
        }
      } catch { /* ignore malformed JSON-LD */ }
    }
    if (!p) {
      var el = document.querySelector('[data-product-id]');
      if (el) {
        p = {
          id: el.getAttribute('data-product-id'),
          name: el.getAttribute('data-product-name') || undefined,
          image: el.getAttribute('data-product-image') || undefined,
          priceCents: el.getAttribute('data-product-price') ? toCents(el.getAttribute('data-product-price')) : undefined,
          currency: el.getAttribute('data-product-currency') || undefined
        };
      }
    }
    if (!p) {
      var meta = function (name) {
        var m = document.querySelector('meta[property="' + name + '"]');
        return m ? m.getAttribute('content') : undefined;
      };
      if (meta('product:price:amount') || meta('og:type') === 'product') {
        p = {
          id: meta('product:retailer_item_id') || location.pathname,
          name: meta('og:title'),
          image: meta('og:image'),
          priceCents: meta('product:price:amount') ? toCents(meta('product:price:amount')) : undefined,
          currency: meta('product:price:currency')
        };
      }
    }
    if (p && !p.url) p.url = location.href;
    return p;
  }

  // ---- iframe ------------------------------------------------------------
  var frame = document.createElement('iframe');
  var ready = false;
  var queue = [];
  var pending = {};
  var rpcSeq = 0;
  var listeners = {};
  var isOpen = false;
  // ?negotiation=neg_… on any page that carries the widget opens the chat on that
  // negotiation and follows it live (a buyer agent negotiating over MCP, for example).
  // The id is what gives access to a conversation, as on the API itself.
  var watched = null;
  try { watched = new URLSearchParams(location.search).get('negotiation') || null; } catch { /* no URL API */ }
  var isExpanded = false;
  var mobileQuery = window.matchMedia ? window.matchMedia('(max-width: 520px)') : { matches: false };
  var side = cfg.position === 'left' ? 'left' : 'right';

  frame.title = 'Negotiation chat';
  frame.setAttribute('allow', 'clipboard-write');
  frame.src = frameUrl.href;
  frame.style.cssText =
    'position:fixed;bottom:0;' + side + ':0;border:0;background:transparent;color-scheme:light;' +
    'z-index:' + (cfg.zIndex || 2147483000) + ';width:110px;height:106px;max-width:100vw;max-height:100vh;';

  function layout() {
    var mobile = mobileQuery.matches;
    if (!isOpen) {
      frame.style.width = '110px';
      frame.style.height = '106px';
    } else if (mobile) {
      frame.style.width = '100vw';
      frame.style.height = '100vh';
      frame.style.height = '100dvh';
    } else {
      // The panel sits 28px from the edge, above the launcher; the rest is room for its shadow.
      frame.style.width = isExpanded ? '608px' : '472px';
      frame.style.height = isExpanded ? 'min(914px, 100vh)' : 'min(824px, 100vh)';
    }
    post({ type: 'viewport', mobile: mobile });
  }
  if (mobileQuery.addEventListener) mobileQuery.addEventListener('change', layout);

  function post(msg) {
    msg.nc = 1;
    if (!ready && msg.type !== 'init') return queue.push(msg);
    frame.contentWindow.postMessage(msg, frameOrigin);
  }

  function call(method, params) {
    return new Promise(function (resolve, reject) {
      var id = ++rpcSeq;
      pending[id] = { resolve: resolve, reject: reject };
      post({ type: 'rpc', id: id, method: method, params: params || {} });
    });
  }

  function emit(name, payload) {
    (listeners[name] || []).concat(listeners['*'] || []).forEach(function (fn) {
      try { fn(payload, name); } catch { /* listener errors stay in the store page */ }
    });
  }

  window.addEventListener('message', function (e) {
    if (e.source !== frame.contentWindow || e.origin !== frameOrigin) return;
    var msg = e.data;
    if (!msg || msg.nc !== 1) return;
    if (msg.type === 'ready') {
      post({
        type: 'init',
        config: {
          websiteId: websiteId,
          sessionId: sessionId,
          apiUrl: cfg.apiUrl || frameOrigin + '/api',
          adapter: cfg.adapter || 'http',
          negotiationId: cfg.negotiationId || watched,
          buyerLabel: cfg.buyerLabel || null,
          brand: cfg.brand || {},
          product: detectProduct() || null,
          pageUrl: location.href,
          open: cfg.open != null ? cfg.open : (watched ? true : undefined),
          side: side,
          agentDemo: !!cfg.agentDemo,
          starters: cfg.starters || null,
          mobile: mobileQuery.matches
        }
      });
      ready = true;
      queue.splice(0).forEach(post);
    } else if (msg.type === 'resize') {
      isOpen = !!msg.open;
      isExpanded = !!msg.expanded;
      layout();
      emit(isOpen ? 'open' : 'close');
    } else if (msg.type === 'reset_request') {
      api.reset();
    } else if (msg.type === 'event') {
      emit(msg.event.type, msg.event);
    } else if (msg.type === 'rpc_result' && pending[msg.id]) {
      var p = pending[msg.id];
      delete pending[msg.id];
      if (msg.error) p.reject(new Error(msg.error));
      else p.resolve(msg.result);
    }
  });

  function mount() { document.body.appendChild(frame); }
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);

  // ---- public API: the external agent interface ---------------------------
  // Every method drives the same negotiation session as the human chat, through
  // the same backend adapter. Calls are shown in the chat as the buyer's agent.
  var api = {
    __nc: true,
    open: function () { return call('open'); },
    close: function () { return call('close'); },
    toggle: function () { return call('toggle'); },
    on: function (name, fn) {
      (listeners[name] = listeners[name] || []).push(fn);
      return function () { listeners[name] = listeners[name].filter(function (f) { return f !== fn; }); };
    },
    getProduct: function () { return call('getProduct'); },
    startNegotiation: function (params) { return call('startNegotiation', params); },
    sendMessage: function (text) {
      return call('sendMessage', typeof text === 'string' ? { text: text } : text);
    },
    submitOffer: function (params) { return call('submitOffer', params); },
    acceptOffer: function (params) {
      return call('acceptOffer', typeof params === 'string' ? { offerId: params } : params);
    },
    getCheckout: function () { return call('getCheckout'); },
    getPaymentStatus: function () { return call('getPaymentStatus'); },
    getState: function () { return call('getState'); },
    reset: function () {
      sessionId = store(sessionKey, uuid());
      return call('reset', { sessionId: sessionId });
    }
  };

  // Tool descriptors: registered with WebMCP when the browser supports it, and
  // readable by any other agent runtime through NegotiationChat.tools.
  var obj = function (properties, required) {
    return { type: 'object', properties: properties || {}, required: required || [] };
  };
  api.tools = [
    { name: 'negotiation_get_product', method: 'getProduct',
      description: 'Get the product on this page: id, name, list price in cents, currency.',
      inputSchema: obj() },
    { name: 'negotiation_start', method: 'startNegotiation',
      description: 'Start (or resume) a price negotiation with the store agent for the product on this page. Returns the negotiation state.',
      inputSchema: obj() },
    { name: 'negotiation_send_message', method: 'sendMessage',
      description: 'Send a free-text message to the store agent and get its reply, plus any offer, market evidence or checkout link it produced.',
      inputSchema: obj({ text: { type: 'string' } }, ['text']) },
    { name: 'negotiation_submit_offer', method: 'submitOffer',
      description: 'Submit an offer or counteroffer. priceCents is the price per unit in cents. Returns the store agent response: accepted with a checkout link, or a counteroffer.',
      inputSchema: obj({
        priceCents: { type: 'integer', minimum: 1 },
        quantity: { type: 'integer', minimum: 1 },
        message: { type: 'string' }
      }, ['priceCents']) },
    { name: 'negotiation_accept_offer', method: 'acceptOffer',
      description: 'Accept the store agent\'s current offer (or the one given by offerId). Returns the checkout link created by the server.',
      inputSchema: obj({ offerId: { type: 'string' } }) },
    { name: 'negotiation_get_checkout', method: 'getCheckout',
      description: 'Get the checkout link for the agreed deal, or null if no deal is agreed yet.',
      inputSchema: obj() },
    { name: 'negotiation_get_payment_status', method: 'getPaymentStatus',
      description: 'Get the payment status of the agreed deal: none, pending, paid or failed.',
      inputSchema: obj() }
  ];

  function registerWebMCP() {
    var mc = navigator.modelContext;
    if (cfg.webmcp === false || !mc || typeof mc.registerTool !== 'function') return;
    api.tools.forEach(function (tool) {
      try {
        mc.registerTool({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          execute: function (args) {
            return api[tool.method](args || {}).then(function (result) {
              return { content: [{ type: 'text', text: JSON.stringify(result) }] };
            });
          }
        });
      } catch { /* tool already registered or API shape changed */ }
    });
  }
  registerWebMCP();

  window.NegotiationChat = api;
  if (typeof cfg.onReady === 'function') cfg.onReady(api);
})();
