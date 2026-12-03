"""Joulu & Co.: builds the static store (HTML pages + assets/catalogue.js).

Usage: python3 -I build.py
All content (products, prices, copy, settings) lives in this file. Pages are rewritten on every run.
"""
import html
import json
import os
import struct

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = "assets/img/"

# ---------------------------------------------------------------- Settings
BRAND = "Joulu & Co."
DELIVERY = "Free shipping across the EU, in 7 to 12 business days."
RETURNS = "14-day returns."
ASSURE = DELIVERY + " " + RETURNS

# Checkout: set the Shopify domain and the variant id of each SKU to turn on the "Check out" button
# (it then opens Shopify checkout with the cart). Empty = a holding message.
CHECKOUT = {"shopifyDomain": "", "variants": {}}

# Negotiation: the platform's chat bubble (issue #6), installed like Crisp. The platform is the Next.js app;
# ?platform=https://host overrides its address (kept for the session). The product is the one in the app's catalog.
PLATFORM = "http://localhost:3000"
NEGOTIATION_PRODUCT = {"id": "prod_demo_down_parka", "priceCents": 12000}


# To fill in before going live (highlighted on the legal pages).
def todo(label):
    return f'<span class="tbc">[to fill in: {label}]</span>'


# ---------------------------------------------------------------- Catalog
PIECES = ["Jacket", "Trousers", "Hat", "Belt", "Gloves", "Boot covers", "Beard", "Wig", "Eyebrows", "Satin gift sack"]
SIZES = [("M", "96 to 102 cm", "170 to 178 cm"), ("L", "102 to 110 cm", "175 to 183 cm"), ("XL", "110 to 118 cm", "178 to 186 cm"),
         ("XXL", "118 to 126 cm", "180 to 188 cm"), ("3XL", "126 to 136 cm", "182 to 190 cm")]

PRODUCTS = [
    {
        "slug": "santa-suit",
        "kind": "Santa Claus suit · Adult",
        "name": "Deluxe Velvet Santa Claus Suit",
        "short": "Complete set, 10 pieces",
        "lede": "Thick velvet, dense white faux fur, a gold-buckle belt. Everything it takes to be Santa, from the hat down to the boot covers.",
        "option": "Velvet",
        "variants": [{"id": "red", "name": "Classic red", "swatch": "#b3121f", "image": "santa-tree"}],
        "formats": [
            {"id": "solo", "name": "10-piece set", "price": 120},
            {"id": "duo", "name": "The Duo, two sets", "sub": "15% less than two sets bought separately", "price": 204},
        ],
        "gallery": [
            ("santa-tree", "The Deluxe suit worn with hat, beard and white gloves, in front of a decorated tree"),
            ("santa-armchair", "The full suit worn, seated in an armchair, black boot covers"),
            ("santa-hallway", "The Deluxe suit worn full length, black belt, red sack and a bell"),
            ("santa-closeup", "The suit up close: velvet, faux fur and buckled belt"),
            ("santa-letter", "Santa in the Deluxe suit, in an armchair, reading a letter"),
        ],
        "specs": [
            ("Material", "320 g/m² velvet, faux fur"),
            ("Pieces", "10, see the list"),
            ("Sizes", "M to 3XL"),
            ("Care", "Hand wash, cold"),
        ],
    },
]
BY_SLUG = {p["slug"]: p for p in PRODUCTS}


def euro(n):
    return "€" + (f"{n:,.0f}" if float(n).is_integer() else f"{n:,.2f}")


def e(s):
    return html.escape(s, quote=True)


def jpeg_size(path):
    with open(path, "rb") as f:
        data = f.read()
    i = 2
    while i < len(data):
        if data[i] != 0xFF:
            i += 1
            continue
        marker = data[i + 1]
        if marker in (0xC0, 0xC1, 0xC2):
            h, w = struct.unpack(">HH", data[i + 5:i + 9])
            return w, h
        i += 2 + struct.unpack(">H", data[i + 2:i + 4])[0]
    raise ValueError(path)


def img(name, alt, sizes="100vw", eager=False, attrs=""):
    w, h = jpeg_size(os.path.join(HERE, IMG, name + ".jpg"))
    load = 'loading="eager" fetchpriority="high"' if eager else 'loading="lazy"'
    return (f'<img src="{IMG}{name}.jpg" srcset="{IMG}{name}-800.jpg 800w, {IMG}{name}.jpg {w}w" sizes="{sizes}" '
            f'width="{w}" height="{h}" alt="{e(alt)}" {load} decoding="async"{attrs}>')


# ---------------------------------------------------------------- Shared layout
NAV = [("shop.html", "Shop"), ("santa-suit.html", "The Suit"), ("santa-suit.html#sizes", "Size guide")]
FOOT = [("shipping-returns.html", "Shipping & returns"), ("terms.html", "Terms of sale"), ("legal-notice.html", "Legal notice"),
        ("privacy.html", "Privacy"), ("contact.html", "Contact")]


WIDGET = """<script>
/* Negotiation (issue #6): the chat bubble, installed like Crisp. */
(function () {
  var q = new URLSearchParams(location.search).get('platform');
  try { if (q) sessionStorage.setItem('jc.platform', q); else q = sessionStorage.getItem('jc.platform'); } catch (e) {}
  var base = (q || '%(platform)s').replace(/\\/$/, '');
  window.NegotiationChatConfig = {
    websiteId: 'store_demo',
    apiUrl: base + '/api',
    adapter: 'auto',
    product: { id: '%(id)s', name: '%(name)s', priceCents: %(cents)d, currency: 'EUR',
               image: new URL('assets/img/santa-tree-800.jpg', location.href).href },
    brand: { name: '%(brand)s', color: '#b3121f', tagline: 'Not sure about the price? Make an offer.', placeholder: 'Your offer or your question…' },
    starters: ['I’ll take two suits if you cut me a deal.', 'I saw it cheaper somewhere else.', 'What’s your best price?']
  };
  var s = document.createElement('script');
  s.src = base + '/widget/widget.js';
  s.async = true;
  document.body.appendChild(s);
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-negotiate]') && window.NegotiationChat) { e.preventDefault(); window.NegotiationChat.open(); }
  });
})();
</script>
""" % {"platform": PLATFORM, "id": NEGOTIATION_PRODUCT["id"], "cents": NEGOTIATION_PRODUCT["priceCents"],
       "name": "Deluxe Velvet Santa Claus Suit", "brand": BRAND}


def page(filename, title, description, body, current=None, scripts=True, noindex=False):
    cur = ' aria-current="page"'
    nav = "".join(f'<a href="{h}"{cur if h == current else ""}>{e(t)}</a>' for h, t in NAV)
    foot = "".join(f'<a href="{h}">{e(t)}</a>' for h, t in FOOT)
    robots = '<meta name="robots" content="noindex">\n' if noindex else ""
    js = '<script src="assets/catalogue.js"></script>\n<script src="assets/site.js"></script>\n' if scripts else ""
    doc = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(description)}">
{robots}<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(description)}">
<meta property="og:type" content="website">
<meta property="og:image" content="{IMG}scene-tree.jpg">
<link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
<link rel="preload" href="assets/fonts/hedvig-letters-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="assets/site.css">
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<div class="announce caps">Free EU shipping · Delivered before Christmas · Price negotiable</div>
<header class="top">
  <nav class="left caps" aria-label="Main navigation">{nav}</nav>
  <a class="wordmark" href="index.html" aria-label="{e(BRAND)}, home">{e(BRAND)}</a>
  <a class="right caps" href="cart.html">Cart (<span data-cart-count>0</span>)</a>
</header>

<main id="content">
{body}
</main>

<footer class="foot caps">
  <div class="in">
    <span>{e(BRAND)}</span>
    <nav aria-label="Information">{foot}</nav>
  </div>
</footer>
{js}{WIDGET}</body>
</html>
"""
    with open(os.path.join(HERE, filename), "w", encoding="utf-8") as f:
        f.write(doc)
    print("ok", filename)


def card(href, image, alt, name, price, sub, sizes="(min-width: 1100px) 25vw, 50vw"):
    return (f'<a class="card" href="{href}"><div class="frame">{img(image, alt, sizes)}</div>'
            f'<div class="meta caps"><span>{e(name)}</span><span>{price}</span></div><div class="sub">{e(sub)}</div></a>')


FACTS = """<section class="facts" aria-label="Shipping, returns, contact">
  <div><h3 class="caps">Free shipping</h3><p>Across the EU, in 7 to 12 business days. The delivery date is shown before you pay.</p></div>
  <div><h3 class="caps">14-day returns</h3><p>Wrong size? You have 14 days after delivery to send it back.</p></div>
  <div><h3 class="caps">A question, an offer</h3><p>Open the chat at the bottom of the page: our assistant answers right away, and it negotiates.</p></div>
</section>"""


# ---------------------------------------------------------------- Home
def range_cards(sz):
    return "".join([
        card("santa-suit.html", "santa-tree", "The Deluxe suit worn in front of a Christmas tree", "The Deluxe suit", euro(120), "10-piece set, red velvet", sz),
        card("santa-suit.html?format=duo", "santa-hallway", "The Deluxe suit worn, with the gift sack", "The Duo", euro(204), "Two sets, 15% less", sz),
        card("santa-suit.html#sizes", "santa-armchair", "The full suit worn, seated", "M to 3XL", "Guide", "Roomy cut, made to fit padding", sz),
    ])


def build_home():
    body = f"""<section class="hero dark">
  {img("scene-tree", "Santa in the red Deluxe suit in front of a decorated tree", "100vw", eager=True)}
  <div class="over">
    <h1>Santa Claus,<br>in real velvet.</h1>
    <p>A complete 10-piece suit, from the hat down to the boot covers. Order by 15 December and it arrives before Christmas Eve.</p>
    <a class="cta inline caps light" href="santa-suit.html">See the suit</a>
  </div>
</section>

<section class="range">
  <header><h2>One suit, complete.</h2><a class="link caps" href="shop.html">The whole shop</a></header>
  <div class="grid three">{range_cards("(min-width: 1100px) 33vw, 50vw")}</div>
</section>

<section class="split flip">
  <div class="txt">
    <h2>Everything is<br>in the box.</h2>
    <p>Jacket, trousers, hat, belt, gloves, boot covers, beard, wig, eyebrows and a satin gift sack. Nothing else to buy: open it, put it on, ring the doorbell.</p>
    <div class="more"><a class="link caps" href="santa-suit.html">The suit, {euro(120)}</a></div>
  </div>
  <div class="img">{img("santa-armchair", "The full suit worn, from the hat to the boot covers", "(min-width: 900px) 40vw, 100vw")}</div>
</section>

<section class="split" style="padding-top:0">
  <div class="txt">
    <h2>One for you,<br>one for the stand-in.</h2>
    <p>The Duo brings two complete sets, in the sizes you choose. {euro(204)} for both, 15% less. Handy for big families, schools and office parties.</p>
    <div class="more"><a class="cta inline caps" href="santa-suit.html?format=duo">Choose the Duo</a></div>
  </div>
  <div class="img">{img("santa-hallway", "The Deluxe suit worn, red sack in hand", "(min-width: 900px) 40vw, 100vw")}</div>
</section>

{FACTS}"""
    page("index.html", f"{BRAND} · Santa Claus suits",
         f"{BRAND}: the Deluxe velvet Santa Claus suit, a complete 10-piece set. Free EU shipping, delivered before Christmas.",
         body)


# ---------------------------------------------------------------- Shop
def build_shop():
    sz = "(min-width: 1100px) 33vw, 50vw"
    body = f"""<section class="range" style="padding-top:72px">
  <header><h1 style="font-size:48px;letter-spacing:-.02em;line-height:1.08">The shop</h1><span class="muted">The Deluxe suit, on its own or as a Duo</span></header>
  <div class="grid three">{range_cards(sz)}</div>
</section>
<div style="height:120px"></div>
{FACTS}"""
    page("shop.html", f"The shop · {BRAND}",
         "The Deluxe red velvet Santa Claus suit, a complete 10-piece set, on its own or as a Duo.",
         body, current="shop.html")


# ---------------------------------------------------------------- Product page
SUIT_FAQ = [
    ("Which size should I pick?", "The suit runs roomy, to leave space for padding. Take your usual size; if you are between two sizes, take the larger one. The size guide is just above."),
    ("Is the beard comfortable?", "It is made of soft synthetic fibre on a light mesh, with elastic behind the ears. The moustache leaves your mouth free to talk and eat."),
    ("How do I look after it?", "Hand wash, cold, dry flat. Brush the beard and wig gently, no hot water."),
    ("Will it arrive before Christmas?", "Shipping is free across the EU and takes 7 to 12 business days. Order by 15 December and it arrives before Christmas Eve."),
    ("What if it doesn't suit me?", "You have 14 days after delivery to send it back, unworn. Details are on the Shipping & returns page."),
]

ICONS = {
    "tag": '<svg viewBox="0 0 24 24"><path d="M3 12V4h8l10 10-8 8L3 12z"/><circle cx="7.5" cy="8.5" r="1.5"/></svg>',
    "truck": '<svg viewBox="0 0 24 24"><path d="M2 6h12v10H2zM14 10h4l4 4v2h-8z"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></svg>',
    "back": '<svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/></svg>',
    "chat": '<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/></svg>',
}


def buy_box(p):
    f0 = p["formats"][0]
    perks = [("tag", "15% off from two suits, with the Duo"), ("truck", "Free EU shipping, 7 to 12 business days"),
             ("back", "Free returns within 14 days"), ("chat", 'Price negotiable: <a href="#" data-negotiate>make an offer</a> to our assistant')]
    out = [f'<aside class="buy" data-product="{p["slug"]}">',
           f'<div class="kind caps muted">{e(p["kind"])}</div>',
           f'<h1>{e(p["name"])}</h1>',
           f'<div class="price big" data-price>{euro(f0["price"])}</div>',
           '<div class="ttc muted">VAT included, free shipping</div>',
           '<ul class="perks">' + "".join(f"<li>{ICONS[i]}<span>{t}</span></li>" for i, t in perks) + "</ul>",
           f'<p class="lede">{e(p["lede"])}</p>']
    if len(p["variants"]) > 1:
        sw = "".join(
            f'<button type="button" class="wood" aria-pressed="{"true" if i == 0 else "false"}" data-variant="{v["id"]}" '
            f'aria-label="{e(v["name"])}"><span style="background:{v["swatch"]}"></span></button>'
            for i, v in enumerate(p["variants"]))
        out.append(f'<div class="field"><div class="label"><span class="caps">{e(p["option"])}</span>'
                   f'<span id="variantname">{e(p["variants"][0]["name"])}</span></div><div class="woods">{sw}</div></div>')
    sizes = "".join(f'<button type="button" class="size" aria-pressed="{"true" if n == "XL" else "false"}" data-size="{n}">{n}</button>'
                    for n, _, _ in SIZES)
    out.append('<div class="field"><div class="label"><span class="caps">Size</span><a class="link muted" href="#sizes">Size guide</a></div>'
               f'<div class="sizes">{sizes}</div></div>')
    of = "".join(
        f'<button type="button" class="offer" aria-pressed="{"true" if i == 0 else "false"}" data-format="{f["id"]}">'
        f'<span>{e(f["name"])}{"<small>" + e(f["sub"]) + "</small>" if f.get("sub") else ""}</span><span>{euro(f["price"])}</span></button>'
        for i, f in enumerate(p["formats"]))
    out.append(f'<div class="field"><div class="label"><span class="caps">Set</span></div><div class="offers">{of}</div></div>')
    out.append('<button type="button" class="cta caps" data-add>Add to cart</button>')
    out.append('<button type="button" class="cta ghost caps negotiate" data-negotiate>Negotiate the price</button>')
    out.append('<p class="added" id="added" role="status" aria-live="polite"></p>')
    out.append('<div class="pay"><span class="muted">Secure payment by Creem</span><span class="chips"><b>Visa</b><b>Mastercard</b><b>Apple Pay</b><b>Google Pay</b></span></div>')
    out.append('<div class="notice-box">Order by <b>15 December</b>, delivered before Christmas Eve.</div>')
    specs = "".join(f"<div><dt>{e(k)}</dt><dd>{e(v)}</dd></div>" for k, v in p["specs"])
    out.append(f'<dl class="specs">{specs}</dl>')
    out.append("</aside>")
    return "\n      ".join(out)


def gallery(p):
    first = p["gallery"][0]
    main = img(first[0], first[1], "(min-width: 900px) 60vw, 100vw", eager=True, attrs=' id="main"')
    thumbs = '<div class="thumbs">' + "".join(
        f'<button type="button" aria-current="{"true" if i == 0 else "false"}" data-src="{IMG}{n}.jpg">'
        f'<img src="{IMG}{n}-800.jpg" alt="{e(a)}" loading="lazy" decoding="async"></button>'
        for i, (n, a) in enumerate(p["gallery"])) + "</div>"
    return f'<div class="gallery"><div class="main">{main}</div>{thumbs}</div>'


def buybar(p):
    return (f'<div class="buybar"><div class="n">{e(p["name"])}<br><span class="muted" data-price>{euro(p["formats"][0]["price"])}</span></div>'
            f'<button type="button" class="cta caps" data-add>Add</button></div>')


def build_suit():
    p = BY_SLUG["santa-suit"]
    faq = "".join(f"<details><summary>{e(q)}</summary><p>{e(a)}</p></details>" for q, a in SUIT_FAQ)
    pieces = "".join(f"<li>{e(x)}</li>" for x in PIECES)
    rows = "".join(f"<tr><td>{n}</td><td>{c}</td><td>{h}</td></tr>" for n, c, h in SIZES)
    jsonld = json.dumps({
        "@context": "https://schema.org", "@type": "Product", "sku": NEGOTIATION_PRODUCT["id"], "name": p["name"],
        "description": p["lede"], "brand": {"@type": "Brand", "name": BRAND}, "image": IMG + "santa-tree.jpg",
        "offers": {"@type": "Offer", "price": f'{p["formats"][0]["price"]:.2f}', "priceCurrency": "EUR", "availability": "https://schema.org/InStock"},
    }, ensure_ascii=False)
    body = f"""<script type="application/ld+json">{jsonld}</script>
<section class="product">
    {gallery(p)}
    {buy_box(p)}
</section>

<section class="stance">
  <h2>Santa Claus,<br>for real.</h2>
  <p>A Santa suit gets judged in three seconds, at the front door: the beard, the velvet, the boots. This one is made to pass the test, up close, under the living-room lights.</p>
  <ul class="pieces">{pieces}</ul>
</section>

<section class="band">
  <figure>{img("santa-closeup", "The velvet, the faux fur and the buckled belt, up close", "(min-width: 900px) 50vw, 100vw")}<figcaption class="caps"><span>Velvet and faux fur</span><span>{euro(120)}</span></figcaption></figure>
  <figure>{img("santa-hallway", "The Deluxe suit worn full length", "(min-width: 900px) 50vw, 100vw")}<figcaption class="caps"><span>The Duo, two sets</span><span>{euro(204)}</span></figcaption></figure>
</section>
<p class="note">Thick velvet with a soft sheen, dense faux fur that doesn't shed, a gold-tone metal buckle.</p>

<section class="full">{img("scene-armchair", "The suit worn, in an armchair by the tree", "100vw")}</section>

<section class="sizeguide" id="sizes">
  <h2>Size guide</h2>
  <p class="muted">Roomy cut, made to fit padding. If you are between two sizes, take the larger one.</p>
  <table><tr><th>Size</th><th>Chest</th><th>Height</th></tr>{rows}</table>
</section>

<section class="faq">
  <h2>Before you choose</h2>
  {faq}
</section>

<section class="end">
  {img("santa-tree", "The Deluxe suit worn in front of a Christmas tree", "560px")}
  <h2>{e(p["name"])}</h2>
  <div class="price">{euro(120)}, or {euro(204)} for the Duo</div>
  <a class="cta inline caps" href="#content">Pick your size</a>
  <p class="assure">{ASSURE}</p>
</section>
{buybar(p)}"""
    page("santa-suit.html", f"{p['name']} · {BRAND}",
         f"Deluxe velvet Santa Claus suit, a complete 10-piece set: jacket, trousers, hat, belt, gloves, boot covers, beard, wig, eyebrows, gift sack. {euro(120)}, free shipping.",
         body, current="santa-suit.html")


# ---------------------------------------------------------------- Cart
def build_cart():
    body = """<section class="cart">
  <h1>Your cart</h1>
  <div id="cart"><noscript><p>The cart needs JavaScript to display.</p></noscript></div>
</section>"""
    page("cart.html", f"Cart · {BRAND}", f"Your {BRAND} cart.", body, noindex=True)


# ---------------------------------------------------------------- Text pages
def text_page(filename, title, intro, sections, description):
    parts = [f"<h1>{e(title)}</h1>", f'<p class="intro">{intro}</p>']
    for h, content in sections:
        parts.append(f"<h2>{e(h)}</h2>")
        parts.append(content)
    page(filename, f"{title} · {BRAND}", description, '<article class="page">\n' + "\n".join(parts) + "\n</article>")


def build_texts():
    seller = todo("company name, legal form, registered address, company number")
    mail = todo("contact email address")

    text_page("shipping-returns.html", "Shipping & returns",
              "Shipping is free across the EU. You have 14 days to change your mind.", [
        ("Shipping", """<table><tr><th>Destination</th><th>Delivery time</th><th>Price</th></tr>
<tr><td>European Union</td><td>7 to 12 business days</td><td>Free</td></tr></table>
<p>Delivery time starts when your order is confirmed. You get an email with the tracking number when it ships.</p>
<p>If a parcel hasn't arrived within the stated time, write to us: we track it down, send another one or refund you.</p>"""),
        ("Returns", f"""<p>You have 14 days after delivery to tell us you want to send an item back, without giving a reason. This is your right of withdrawal.</p>
<ul><li>Email us at {mail} with your order number.</li>
<li>Send the item back, unused and in its packaging, within 14 days of your request.</li>
<li>We refund the price you paid within 14 days of your request; we may wait until we receive the item or proof that it was shipped.</li></ul>
<p>Return shipping costs: {todo("paid by the customer or by the store")}. Return address: {todo("address")}.</p>"""),
        ("Damaged or faulty item", f"""<p>Send a photo to {mail}. We replace or refund the item, at no cost to you.</p>
<p>Every item is covered by the EU legal guarantee of conformity for two years from delivery.</p>"""),
    ], f"Free EU shipping in 7 to 12 business days, 14-day returns: the {BRAND} terms.")

    text_page("terms.html", "Terms of sale",
              f"These terms apply to every order placed on the {BRAND} store. Version of {todo('publication date')}.", [
        ("Seller", f"<p>{seller}. Contact: {mail}.</p>"),
        ("Products and prices", f"""<p>Items are described and photographed as faithfully as possible. The shade of the velvet may vary slightly with your screen and the light.</p>
<p>Prices are in euros, all taxes included. {todo("VAT scheme")}. Shipping within the EU is free. The price that applies is the one shown when you place the order.</p>"""),
        ("Ordering and payment", f"""<p>An order is recorded once the cart is confirmed and paid in full. A confirmation email summarises the order.</p>
<p>Accepted payment methods: {todo("card, other methods")}. Payment is processed by {todo("payment provider")}; we never store card details.</p>"""),
        ("Delivery", """<p>Orders are delivered within the EU in 7 to 12 business days, to the address given at checkout. If delivery is more than 7 days late, you can cancel the order and get a refund.</p>"""),
        ("Right of withdrawal", f"""<p>You have 14 days from delivery to withdraw, without giving a reason. Tell us in writing at {mail}, then send the item back within 14 days. The refund, including the original shipping cost, is made within 14 days of your request; it may be held until we receive the item or proof that it was shipped.</p>
<p>Return shipping costs: {todo("paid by the customer or by the store")}.</p>"""),
        ("Guarantees", """<p>The seller is bound by the legal guarantee of conformity for two years from delivery, as set out in EU consumer law.</p>
<p>If an item does not conform, you can ask for it to be repaired or replaced or, failing that, for a price reduction or a refund.</p>"""),
        ("Complaints and disputes", f"""<p>Send any complaint to {mail}. If no solution is found, you can turn to a consumer dispute resolution body: {todo("name and address of the body")}.</p>"""),
        ("Governing law", f"<p>These terms are governed by {todo('governing law')}.</p>"),
    ], f"Terms of sale of the {BRAND} store.")

    text_page("legal-notice.html", "Legal notice", "Who publishes and hosts this site.", [
        ("Publisher", f"<p>{seller}.</p><p>Publication director: {todo('name')}. Contact: {mail}.</p>"),
        ("Hosting", f"<p>{todo('host name, address and phone number')}.</p>"),
        ("Intellectual property", f"<p>The text, the images and the {BRAND} brand may not be reproduced without permission.</p>"),
    ], f"Legal notice of the {BRAND} store.")

    text_page("privacy.html", "Privacy",
              "What we do with your data, and what we don't.", [
        ("Data controller", f"<p>{seller}. Contact: {mail}.</p>"),
        ("Data we collect", """<table><tr><th>Data</th><th>Why</th><th>How long</th></tr>
<tr><td>Name, address, email, phone</td><td>Preparing, shipping and tracking your order (performance of the contract)</td><td>For the relationship, then 3 years</td></tr>
<tr><td>Invoices</td><td>Accounting obligation</td><td>10 years</td></tr>
<tr><td>Messages you send us</td><td>Replying to you</td><td>3 years</td></tr></table>
<p>Your cart is kept in your browser, on your device; it is not sent to a server until you order.</p>"""),
        ("Cookies", f"""<p>This site sets no advertising or analytics cookies. Fonts are hosted on the site: no third-party service is called when pages load.</p>
<p>{todo("update if an analytics tool, an ad pixel or a payment module is added")}</p>"""),
        ("Recipients", f"<p>Your data is shared only with the providers needed for your order: payment, shipping, email. {todo('list of providers and countries')}.</p>"),
        ("Your rights", f"""<p>You can ask to access, correct or delete your data, to restrict its processing or to receive it in a portable format, and you can object to its use, by writing to {mail}.</p>
<p>If you are not satisfied with the answer, you can complain to your national data protection authority.</p>"""),
    ], f"Privacy policy of the {BRAND} store.")

    text_page("contact.html", "Contact", "A question about an item, an order or a delivery date: we answer by email.", [
        ("Write to us", f"<p>{mail}</p><p>For an order in progress, include its number: you'll get a faster answer.</p>"),
        ("Before you write", """<p>Delivery times, returns and guarantees are detailed on the <a href="shipping-returns.html">Shipping & returns</a> page.</p>"""),
    ], f"Contact {BRAND}.")

    page("404.html", f"Page not found · {BRAND}", "This page doesn't exist.",
         '<article class="page" style="text-align:center"><h1>This page doesn\'t exist.</h1>'
         '<p class="intro" style="margin:0 auto 32px">The address may have changed.</p>'
         '<a class="cta inline caps" href="shop.html" style="border-bottom:1px solid var(--ink)">Go to the shop</a></article>', noindex=True)


# ---------------------------------------------------------------- Catalog for the cart
def build_catalogue():
    products, skus = {}, {}
    for p in PRODUCTS:
        products[p["slug"]] = {
            "slug": p["slug"], "name": p["name"],
            "variants": [{"id": v["id"], "name": v["name"], "image": IMG + v["image"] + ".jpg"} for v in p["variants"]],
            "formats": [{"id": f["id"], "name": f["name"], "price": f["price"]} for f in p["formats"]],
        }
        for v in p["variants"]:
            for f in p["formats"]:
                duo = f["id"] == "duo"
                option = v["name"] + (" · two sets" if duo else "")
                query = f'?variant={v["id"]}' + ("&format=duo" if duo else "") if len(p["variants"]) > 1 or duo else ""
                skus[f'{p["slug"]}.{v["id"]}.{f["id"]}'] = {
                    "name": "The Deluxe Duo" if duo else p["name"], "option": option, "price": f["price"],
                    "image": IMG + v["image"] + "-800.jpg", "url": p["slug"] + ".html" + query,
                }
    js = ("/* Generated by build.py: do not edit by hand. */\n"
          "window.SQ_CATALOGUE = " + json.dumps({"products": products, "skus": skus}, ensure_ascii=False, indent=1) + ";\n"
          "window.SQ_CONFIG = " + json.dumps({"checkout": CHECKOUT, "assurance": ASSURE}, ensure_ascii=False) + ";\n")
    with open(os.path.join(HERE, "assets/catalogue.js"), "w", encoding="utf-8") as f:
        f.write(js)
    with open(os.path.join(HERE, "assets/favicon.svg"), "w", encoding="utf-8") as f:
        f.write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#141414"/>'
                '<rect x="9" y="9" width="14" height="14" fill="none" stroke="#fff" stroke-width="2"/></svg>\n')
    print("ok catalogue.js", len(skus), "SKUs")


if __name__ == "__main__":
    build_catalogue()
    build_home()
    build_shop()
    build_suit()
    build_cart()
    build_texts()
