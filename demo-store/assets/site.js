/* eslint-disable */
/* Joulu & Co. (based on Square desk): cart (localStorage), product page, cart page. The catalog comes from catalogue.js. */
(() => {
  const CAT = window.SQ_CATALOGUE;
  const CFG = window.SQ_CONFIG;
  const KEY = 'jouluco.cart.v1';
  const euro = (n) => '€' + n.toLocaleString('en-IE', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

  const read = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(raw) ? raw.filter((l) => CAT.skus[l.sku] && l.qty > 0) : [];
    } catch (e) { return []; }
  };
  const write = (lines) => { try { localStorage.setItem(KEY, JSON.stringify(lines)); } catch (e) {} badge(); };
  const count = () => read().reduce((n, l) => n + l.qty, 0);
  const badge = () => document.querySelectorAll('[data-cart-count]').forEach((el) => { el.textContent = count(); });
  const add = (sku) => {
    const lines = read();
    const hit = lines.find((l) => l.sku === sku);
    if (hit) hit.qty = Math.min(hit.qty + 1, 10); else lines.push({ sku, qty: 1 });
    write(lines);
  };
  badge();
  window.addEventListener('storage', badge);

  /* Product page */
  const buy = document.querySelector('[data-product]');
  if (buy) {
    const product = CAT.products[buy.dataset.product];
    const main = document.getElementById('main');
    const priceEls = document.querySelectorAll('[data-price]');
    const added = document.getElementById('added');
    const state = { variant: product.variants[0].id, format: product.formats[0].id };

    const wanted = new URLSearchParams(location.search);
    if (product.variants.some((v) => v.id === wanted.get('variant'))) state.variant = wanted.get('variant');
    if (product.formats.some((f) => f.id === wanted.get('format'))) state.format = wanted.get('format');

    const show = (src, alt) => {
      if (!main || main.getAttribute('src') === src) return;
      main.classList.add('swap');
      const img = new Image();
      img.onload = img.onerror = () => { main.src = src; if (alt) main.alt = alt; main.classList.remove('swap'); };
      img.src = src;
      document.querySelectorAll('.thumbs button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.src === src)));
    };
    const render = (swapImage) => {
      const v = product.variants.find((x) => x.id === state.variant);
      const f = product.formats.find((x) => x.id === state.format);
      document.querySelectorAll('.wood').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.variant === state.variant)));
      document.querySelectorAll('.offer').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.format === state.format)));
      const name = document.getElementById('variantname');
      if (name) name.textContent = v.name;
      priceEls.forEach((el) => { el.textContent = euro(f.price); });
      if (swapImage) show(v.image, product.name + ', ' + v.name.toLowerCase());
    };
    document.querySelectorAll('.wood').forEach((b) => b.addEventListener('click', () => { state.variant = b.dataset.variant; render(true); }));
    document.querySelectorAll('.offer').forEach((b) => b.addEventListener('click', () => { state.format = b.dataset.format; render(false); }));
    document.querySelectorAll('.thumbs button').forEach((b) => b.addEventListener('click', () => show(b.dataset.src, b.querySelector('img').alt)));
    document.querySelectorAll('.size').forEach((b) => b.addEventListener('click', () => {
      state.size = b.dataset.size;
      document.querySelectorAll('.size').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }));
    document.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => {
      add([product.slug, state.variant, state.format].join('.'));
      const size = document.querySelector('.size[aria-pressed="true"]');
      if (added) added.innerHTML = 'Added to cart' + (size ? ', size ' + size.dataset.size : '') + '. <a href="cart.html">View cart</a>';
    }));
    render(state.variant !== product.variants[0].id);

    const bar = document.querySelector('.buybar');
    const cta = buy.querySelector('[data-add]');
    if (bar && cta && 'IntersectionObserver' in window) {
      new IntersectionObserver(([e]) => bar.classList.toggle('on', !e.isIntersecting && e.boundingClientRect.top < 0)).observe(cta);
    }
  }

  /* Direct add (cards, home) */
  document.querySelectorAll('[data-add-sku]').forEach((b) => b.addEventListener('click', () => {
    add(b.dataset.addSku);
    location.href = 'cart.html';
  }));

  /* Cart page */
  const cart = document.getElementById('cart');
  if (cart) {
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const draw = () => {
      const lines = read();
      if (!lines.length) {
        cart.innerHTML = '<div class="empty"><p>Your cart is empty.</p><a class="cta inline caps" href="shop.html">Go to the shop</a></div>';
        return;
      }
      let total = 0;
      const rows = lines.map((l) => {
        const s = CAT.skus[l.sku];
        total += s.price * l.qty;
        return '<div class="line">'
          + '<a class="frame" href="' + s.url + '"><img src="' + s.image + '" alt="' + esc(s.name) + '"></a>'
          + '<div><a href="' + s.url + '">' + esc(s.name) + '</a><div class="opt">' + esc(s.option) + '</div>'
          + '<div class="tools"><span class="qty"><button type="button" data-step="-1" data-sku="' + l.sku + '" aria-label="Remove one">–</button><span>' + l.qty + '</span>'
          + '<button type="button" data-step="1" data-sku="' + l.sku + '" aria-label="Add one">+</button></span>'
          + '<button type="button" class="remove" data-remove="' + l.sku + '">Remove</button></div></div>'
          + '<div class="lp">' + euro(s.price * l.qty) + '</div></div>';
      }).join('');
      const ready = CFG.checkout.shopifyDomain && lines.every((l) => CFG.checkout.variants[l.sku]);
      cart.innerHTML = '<div class="cols"><div>' + rows + '</div>'
        + '<aside class="sum"><dl><div><dt>Subtotal</dt><dd>' + euro(total) + '</dd></div>'
        + '<div><dt>Shipping</dt><dd>Free</dd></div>'
        + '<div class="total"><dt>Total</dt><dd>' + euro(total) + '</dd></div></dl>'
        + '<button type="button" class="cta caps" id="checkout">Check out</button>'
        + '<p class="assure">' + esc(CFG.assurance) + '</p>'
        + (ready ? '' : '<p class="notice" id="notice" hidden>Checkout isn\'t connected on this store yet. Your cart is saved.</p>')
        + '</aside></div>';
      document.getElementById('checkout').addEventListener('click', () => {
        if (!ready) { document.getElementById('notice').hidden = false; return; }
        const items = lines.map((l) => CFG.checkout.variants[l.sku] + ':' + l.qty).join(',');
        location.href = 'https://' + CFG.checkout.shopifyDomain + '/cart/' + items;
      });
    };
    cart.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      let lines = read();
      if (t.dataset.step) {
        const l = lines.find((x) => x.sku === t.dataset.sku);
        if (l) l.qty = Math.min(l.qty + Number(t.dataset.step), 10);
        lines = lines.filter((x) => x.qty > 0);
      } else if (t.dataset.remove) {
        lines = lines.filter((x) => x.sku !== t.dataset.remove);
      } else return;
      write(lines); draw();
    });
    draw();
  }
})();
