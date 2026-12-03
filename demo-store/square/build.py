"""Square desk : génère la boutique statique (pages HTML + assets/catalogue.js).

Usage : python3 -I build.py
Les prix sont fournis par le catalogue de l’application. Les pages sont réécrites à chaque lancement.
"""
import html
import json
import os
import struct

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = "assets/img/"

# ---------------------------------------------------------------- Réglages
BRAND = "Square desk"
DELIVERY = "Livraison offerte en France, sous 7 à 12 jours ouvrés."
RETURNS = "Retours sous 14 jours."
ASSURE = DELIVERY + " " + RETURNS

# Paiement : renseigner le domaine Shopify et l'identifiant de variante de chaque référence pour activer
# le bouton « Passer la commande » (il ouvre alors le paiement Shopify avec le panier). Vide = message d'attente.
CHECKOUT = {"shopifyDomain": "", "variants": {}}

# À compléter avant mise en ligne (affiché en couleur sur les pages légales).
def todo(label):
    return f'<span class="tbc">[à compléter : {label}]</span>'

# ---------------------------------------------------------------- Catalogue
PRODUCTS = [
    {
        "slug": "support-square",
        "kind": "Support d'ordinateur portable",
        "name": "Le Support Square",
        "short": "Support pliant en bois",
        "lede": "Du bois, des goupilles de laiton, et l'écran à hauteur des yeux. Il se replie à plat quand la journée est finie.",
        "option": "Bois",
        "variants": [
            {"id": "hetre", "name": "Hêtre clair", "swatch": "#e1b48a", "image": "support-hetre-a"},
            {"id": "noyer", "name": "Noyer", "swatch": "#6b4433", "image": "support-noyer-ouvert"},
        ],
        "formats": [
            {"id": "solo", "name": "Un support"},
            {"id": "duo", "name": "Le Duo", "sub": "Un pour vous, un à offrir"},
        ],
        "gallery": [
            ("support-hetre-a", "Support Square en hêtre clair, ouvert, de trois quarts"),
            ("support-hetre-b", "Support Square en hêtre clair, ouvert, de face"),
            ("support-noyer-ouvert", "Support Square en noyer, ouvert"),
            ("support-noyer-plie", "Support Square en noyer, replié à plat"),
            ("usage-hetre-chene", "Support Square en hêtre sous un ordinateur portable, sur un bureau en chêne"),
            ("usage-noyer-paris-43", "Support Square en noyer sous un ordinateur portable, sur une table en noyer"),
        ],
        "specs": [
            ("Bois", "Hêtre clair ou noyer"),
            ("Articulations", "Goupilles en laiton"),
            ("Ordinateurs", "De 11 à 17 pouces"),
            ("Rangement", "Se replie à plat"),
        ],
    },
    {
        "slug": "support-vertical",
        "kind": "Support vertical",
        "name": "Le Support Vertical",
        "short": "Range l'ordinateur debout",
        "lede": "L'ordinateur fermé se range debout, entre deux joues de bois doublées de feutre. Le bureau retrouve sa place.",
        "option": "Finition",
        "variants": [
            {"id": "chene", "name": "Chêne, une fente", "swatch": "#d6a26c", "image": "vertical-chene"},
            {"id": "noir", "name": "Noir, deux fentes", "swatch": "#2b2a28", "image": "vertical-noir"},
        ],
        "formats": [{"id": "solo", "name": "Un support"}],
        "gallery": [
            ("vertical-chene", "Support Vertical en chêne, une fente"),
            ("vertical-noir", "Support Vertical noir, deux fentes"),
            ("vertical-paire", "Les deux Supports Verticaux, noir et chêne"),
        ],
        "specs": [
            ("Une fente", "16 × 8,4 × 6,5 cm"),
            ("Deux fentes", "16 × 11 × 6,5 cm"),
            ("Intérieur", "Feutre"),
            ("Socle", "Métal noir"),
        ],
        "story": {
            "title": "Fermé, il tient debout.",
            "text": "Une fente pour l'ordinateur, ou deux pour l'ordinateur et la tablette. Le feutre retient l'appareil sans le marquer ; le socle en métal garde l'ensemble droit.",
            "image": ("vertical-paire", "Les deux Supports Verticaux, noir et chêne"),
        },
    },
    {
        "slug": "porte-cartes",
        "kind": "Porte-cartes de visite",
        "name": "Le Porte-cartes",
        "short": "Noyer et laiton",
        "lede": "Un bloc de noyer, une plaque de laiton tenue par deux vis. Les cartes de visite restent droites, à portée de main.",
        "option": "Bois",
        "variants": [{"id": "noyer", "name": "Noyer", "swatch": "#6b4433", "image": "porte-cartes"}],
        "formats": [{"id": "solo", "name": "Un porte-cartes"}],
        "gallery": [("porte-cartes", "Porte-cartes en noyer avec plaque de laiton")],
        "specs": [("Bois", "Noyer"), ("Plaque", "Laiton, deux vis")],
    },
    {
        "slug": "etagere-ecran",
        "kind": "Étagère d'écran",
        "name": "L'Étagère d'écran",
        "short": "Plateau et tablette de rangement",
        "lede": "Un plateau qui relève l'écran, une tablette ajourée en dessous pour le clavier et les carnets. Le dessus du bureau reste libre.",
        "option": "Finition",
        "variants": [{"id": "noyer", "name": "Noyer", "swatch": "#7a5a3c", "image": "etagere"}],
        "formats": [{"id": "solo", "name": "Une étagère"}],
        "gallery": [("etagere", "Étagère d'écran, plateau finition noyer et structure en métal noir")],
        "specs": [("Plateau", "Finition noyer"), ("Structure", "Métal noir"), ("Rangement", "Tablette ajourée sous le plateau")],
    },
]
BY_SLUG = {p["slug"]: p for p in PRODUCTS}


def price(slug, format_id="solo"):
    return "{{price:" + slug + ":" + format_id + "}}"


def numeric_price(slug, format_id):
    return "{{number:" + slug + ":" + format_id + "}}"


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


# ---------------------------------------------------------------- Gabarit commun
NAV = [("boutique.html", "Boutique"), ("support-square.html", "Le Support"), ("support-square.html?format=duo", "Le Duo")]
FOOT = [("livraison-retours.html", "Livraison et retours"), ("cgv.html", "CGV"), ("mentions-legales.html", "Mentions légales"),
        ("confidentialite.html", "Confidentialité"), ("contact.html", "Contact")]


def page(filename, title, description, body, current=None, scripts=True, noindex=False, negotiate=False):
    cur = ' aria-current="page"'
    nav = "".join(f'<a href="{h}"{cur if h == current else ""}>{e(t)}</a>' for h, t in NAV)
    foot = "".join(f'<a href="{h}">{e(t)}</a>' for h, t in FOOT)
    robots = '<meta name="robots" content="noindex">\n' if noindex else ""
    js = '<script src="assets/catalogue.js"></script>\n<script src="assets/site.js"></script>\n' if scripts else ""
    if negotiate:
        js += "<!-- negotiation-widget -->\n"
    doc = f"""<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(description)}">
{robots}<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(description)}">
<meta property="og:type" content="website">
<meta property="og:image" content="{IMG}usage-hetre-chene.jpg">
<link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
<link rel="preload" href="assets/fonts/hedvig-letters-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="assets/site.css">
</head>
<body>
<a class="skip" href="#contenu">Aller au contenu</a>
<header class="top">
  <nav class="left caps" aria-label="Navigation principale">{nav}</nav>
  <a class="wordmark" href="index.html" aria-label="{BRAND}, accueil">{BRAND}</a>
  <a class="right caps" href="panier.html">Panier (<span data-cart-count>0</span>)</a>
</header>

<main id="contenu">
{body}
</main>

<footer class="foot caps">
  <div class="in">
    <span>{BRAND}</span>
    <nav aria-label="Informations">{foot}</nav>
  </div>
</footer>
{js}</body>
</html>
"""
    with open(os.path.join(HERE, filename), "w", encoding="utf-8") as f:
        f.write(doc)
    print("ok", filename)


def card(href, image, alt, name, price, sub, sizes="(min-width: 1100px) 25vw, 50vw"):
    return (f'<a class="card" href="{href}"><div class="frame">{img(image, alt, sizes)}</div>'
            f'<div class="meta caps"><span>{e(name)}</span><span>{price}</span></div><div class="sub">{e(sub)}</div></a>')


def product_card(p, sizes="(min-width: 1100px) 25vw, 50vw"):
    v = p["variants"][0]
    return card(p["slug"] + ".html", v["image"], p["gallery"][0][1], p["name"], price(p["slug"]), p["short"], sizes)


FACTS = f"""<section class="facts" aria-label="Livraison, retours, contact">
  <div><h3 class="caps">Livraison offerte</h3><p>En France, sous 7 à 12 jours ouvrés. Le délai est indiqué avant le paiement.</p></div>
  <div><h3 class="caps">Retours sous 14 jours</h3><p>L'objet ne convient pas ? Vous avez 14 jours après réception pour le renvoyer.</p></div>
  <div><h3 class="caps">Une question</h3><p>Sur un objet, une commande, un délai : <a class="link" href="contact.html">écrivez-nous</a>.</p></div>
</section>"""


# ---------------------------------------------------------------- Accueil
def build_home():
    cards = "".join(product_card(p) for p in PRODUCTS)
    body = f"""<section class="hero">
  {img("usage-hetre-profil", "Le Support Square en hêtre relève un ordinateur portable sur un bureau en chêne", "100vw", eager=True)}
  <div class="over">
    <h1>Le bureau,<br>en bois et en ordre.</h1>
    <p>Des objets qui relèvent l'écran, rangent l'ordinateur et laissent la table libre.</p>
    <a class="cta inline caps" href="support-square.html">Voir le Support Square</a>
  </div>
</section>

<section class="range">
  <header><h2>Peu d'objets, tous en bois.</h2><a class="link caps" href="boutique.html">Toute la boutique</a></header>
  <div class="grid">{cards}</div>
</section>

<section class="split flip">
  <div class="txt">
    <h2>Travailler<br>la tête haute.</h2>
    <p>Posé à plat, un portable fait baisser les yeux, et la tête avec. Le Support Square remonte l'écran à hauteur du regard ; la nuque reste droite.</p>
    <div class="more"><a class="link caps" href="support-square.html">Le Support Square, {price("support-square")}</a></div>
  </div>
  <div class="img">{img("usage-noyer-paris", "Support Square en noyer sous un ordinateur portable, devant une fenêtre", "(min-width: 900px) 40vw, 100vw")}</div>
</section>

<section class="split" style="padding-top:0">
  <div class="txt">
    <h2>Un pour vous,<br>un à offrir.</h2>
    <p>Le Duo réunit deux Supports Square, repliés à plat l'un contre l'autre. {price("support-square", "duo")} les deux.</p>
    <div class="more"><a class="cta inline caps" href="support-square.html?format=duo">Choisir le Duo</a></div>
  </div>
  <div class="img">{img("duo-plie-cadeau", "Deux Supports Square repliés, noyer et hêtre, sur du papier de soie", "(min-width: 900px) 40vw, 100vw")}</div>
</section>

{FACTS}"""
    page("index.html", f"{BRAND} · Objets de bureau en bois",
         "Square desk : des objets de bureau en bois. Support d'ordinateur pliant, support vertical, porte-cartes, étagère d'écran. Livraison offerte en France.",
         body)


# ---------------------------------------------------------------- Boutique
def build_shop():
    s = BY_SLUG["support-square"]
    sz = "(min-width: 1100px) 33vw, 50vw"
    cards = [
        card("support-square.html?bois=hetre", "support-hetre-b", "Support Square en hêtre clair", "Le Support Square", price("support-square"), "Hêtre clair", sz),
        card("support-square.html?bois=noyer", "support-noyer-ouvert", "Support Square en noyer", "Le Support Square", price("support-square"), "Noyer", sz),
        card("support-square.html?format=duo", "duo-plie-cadeau-43", "Deux Supports Square repliés, noyer et hêtre", "Le Duo Square", price("support-square", "duo"), "Deux supports pliants", sz),
    ] + [product_card(p, sz) for p in PRODUCTS if p is not s]
    body = f"""<section class="range" style="padding-top:72px">
  <header><h1 style="font-size:48px;letter-spacing:-.02em;line-height:1.08">La boutique</h1><span class="muted">{len(cards)} objets pour le bureau</span></header>
  <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))">{"".join(cards)}</div>
</section>
<div style="height:120px"></div>
{FACTS}"""
    page("boutique.html", f"La boutique · {BRAND}",
         "Tous les objets Square desk : le Support Square en hêtre ou en noyer, le Duo, le Support Vertical, le Porte-cartes et l'Étagère d'écran.",
         body, current="boutique.html")


# ---------------------------------------------------------------- Fiches produit
SUPPORT_FAQ = [
    ("Mon ordinateur est-il compatible ?", "Le Support Square accueille les ordinateurs portables de 11 à 17 pouces. Deux butées retiennent le bord avant de l'appareil."),
    ("Peut-on l'utiliser sur les genoux ?", "Non. Il est fait pour une surface plane et stable : une table, un bureau, un plan de travail."),
    ("Faut-il un clavier séparé ?", "Non, le clavier reste incliné et utilisable. Pour de longues journées, un clavier et une souris externes permettent de monter l'écran plus haut encore."),
    ("Quand vais-je le recevoir ?", "La livraison est offerte en France et prend 7 à 12 jours ouvrés. Le délai est rappelé avant le paiement."),
    ("Et s'il ne me convient pas ?", "Vous avez 14 jours après réception pour nous le renvoyer. Le détail est sur la page Livraison et retours."),
]


def buy_box(p):
    out = [f'<aside class="buy" data-product="{p["slug"]}">',
           f'<div class="kind caps muted">{e(p["kind"])}</div>',
           f'<h1>{e(p["name"])}</h1>',
           f'<div class="price" data-price>{price(p["slug"])}</div>',
           f'<p class="lede">{e(p["lede"])}</p>']
    if len(p["variants"]) > 1:
        sw = "".join(
            f'<button type="button" class="wood" aria-pressed="{"true" if i == 0 else "false"}" data-variant="{v["id"]}" '
            f'aria-label="{e(v["name"])}"><span style="background:{v["swatch"]}"></span></button>'
            for i, v in enumerate(p["variants"]))
        out.append(f'<div class="field"><div class="label"><span class="caps">{e(p["option"])}</span>'
                   f'<span id="variantname">{e(p["variants"][0]["name"])}</span></div><div class="woods">{sw}</div></div>')
    if len(p["formats"]) > 1:
        of = "".join(
            f'<button type="button" class="offer" aria-pressed="{"true" if i == 0 else "false"}" data-format="{f["id"]}">'
            f'<span>{e(f["name"])}{"<small>" + e(f["sub"]) + "</small>" if f.get("sub") else ""}</span><span>{price(p["slug"], f["id"])}</span></button>'
            for i, f in enumerate(p["formats"]))
        out.append(f'<div class="field"><div class="label"><span class="caps">Format</span></div><div class="offers">{of}</div></div>')
    out.append('<button type="button" class="cta caps" data-add>Ajouter au panier</button>')
    out.append('<button type="button" class="cta ghost caps" data-negotiate>Négocier le prix</button>')
    out.append('<p class="added" id="added" role="status" aria-live="polite"></p>')
    out.append(f'<div class="assure"><span>{DELIVERY}</span><span>{RETURNS}</span></div>')
    specs = "".join(f"<div><dt>{e(k)}</dt><dd>{e(v)}</dd></div>" for k, v in p["specs"])
    out.append(f'<dl class="specs">{specs}</dl>')
    out.append("</aside>")
    return "\n      ".join(out)


def gallery(p):
    first = p["gallery"][0]
    main = img(first[0], first[1], "(min-width: 900px) 60vw, 100vw", eager=True, attrs=' id="main"')
    thumbs = ""
    if len(p["gallery"]) > 1:
        thumbs = '<div class="thumbs">' + "".join(
            f'<button type="button" aria-current="{"true" if i == 0 else "false"}" data-src="{IMG}{n}.jpg">'
            f'<img src="{IMG}{n}-800.jpg" alt="{e(a)}" loading="lazy" decoding="async" width="800" height="600"></button>'
            for i, (n, a) in enumerate(p["gallery"])) + "</div>"
    return f'<div class="gallery"><div class="main">{main}</div>{thumbs}</div>'


def buybar(p):
    return (f'<div class="buybar"><div class="n">{e(p["name"])}<br><span class="muted" data-price>{price(p["slug"])}</span></div>'
            f'<button type="button" class="cta caps" data-add>Ajouter</button></div>')


def build_support():
    p = BY_SLUG["support-square"]
    faq = "".join(f"<details><summary>{e(q)}</summary><p>{e(a)}</p></details>" for q, a in SUPPORT_FAQ)
    body = f"""<section class="product">
    {gallery(p)}
    {buy_box(p)}
</section>

<section class="stance">
  <h2>Travailler<br>la tête haute.</h2>
  <p>Posé à plat, un portable fait baisser les yeux, et la tête avec. Le Support Square remonte l'écran à hauteur du regard ; la nuque reste droite.</p>
  <p class="fact">Tête droite, la nuque porte environ 5 kg. Penchée à 30°, environ 18 kg.</p>
  <p class="src">Estimation de K. Hansraj, Surgical Technology International, 2014.</p>
</section>

<section class="band">
  <figure>{img("support-hetre-b", "Support Square en hêtre clair", "(min-width: 900px) 50vw, 100vw")}<figcaption class="caps"><span>Hêtre clair</span><span>{price(p["slug"])}</span></figcaption></figure>
  <figure>{img("support-noyer-ouvert", "Support Square en noyer", "(min-width: 900px) 50vw, 100vw")}<figcaption class="caps"><span>Noyer</span><span>{price(p["slug"])}</span></figcaption></figure>
</section>
<p class="note">Deux bois, des goupilles de laiton, des patins qui tiennent la table.</p>

<section class="full">{img("usage-hetre-profil", "Le Support Square vu de profil : l'écran est relevé, le clavier reste incliné", "100vw")}</section>

<section class="split">
  <div class="txt">
    <h2>Replié, il se range<br>comme une règle.</h2>
    <p>Les bras se rabattent sur la base. Il tient dans un sac, un tiroir, une main. Pour les ordinateurs de 11 à 17 pouces.</p>
  </div>
  <div class="img">{img("duo-plie-cadeau", "Deux Supports Square repliés à plat, noyer et hêtre, sur du papier de soie", "(min-width: 900px) 40vw, 100vw")}</div>
</section>

<section class="faq">
  <h2>Avant de choisir</h2>
  {faq}
</section>

<section class="end">
  {img("support-hetre-a", "Support Square en hêtre clair", "560px")}
  <h2>Le Support Square</h2>
  <div class="price">{price(p["slug"])}, ou {price(p["slug"], "duo")} le Duo</div>
  <a class="cta inline caps" href="#contenu">Choisir son bois</a>
  <p class="assure">{ASSURE}</p>
</section>
{buybar(p)}"""
    page("support-square.html", f"Le Support Square, support d'ordinateur portable pliant en bois · {BRAND}",
         "Support d'ordinateur portable pliant en hêtre ou en noyer, goupilles en laiton. Relève l'écran à hauteur des yeux, se replie à plat. " + price(p["slug"]) + ", livraison offerte.",
         body, current="support-square.html", negotiate=True)


def build_product(p):
    others = [q for q in PRODUCTS if q is not p][:3]
    story = ""
    if p.get("story"):
        s = p["story"]
        story = f"""<section class="split" style="padding-top:24px">
  <div class="txt"><h2>{e(s["title"])}</h2><p>{e(s["text"])}</p></div>
  <div class="img wide">{img(s["image"][0], s["image"][1], "(min-width: 900px) 55vw, 100vw")}</div>
</section>
"""
    body = f"""<section class="product">
    {gallery(p)}
    {buy_box(p)}
</section>
{story}
<section class="range" style="padding-top:0;padding-bottom:120px">
  <header><h2>À poser à côté.</h2><a class="link caps" href="boutique.html">Toute la boutique</a></header>
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))">{"".join(product_card(q, "(min-width: 1100px) 33vw, 50vw") for q in others)}</div>
</section>
{FACTS}
{buybar(p)}"""
    page(p["slug"] + ".html", f'{p["name"]} · {BRAND}', p["lede"] + " " + price(p["slug"]) + ", livraison offerte.", body, negotiate=True)


# ---------------------------------------------------------------- Panier
def build_cart():
    body = """<section class="cart">
  <h1>Votre panier</h1>
  <div id="cart"><noscript><p>Le panier a besoin de JavaScript pour s'afficher.</p></noscript></div>
</section>"""
    page("panier.html", f"Panier · {BRAND}", "Votre panier Square desk.", body, noindex=True)


# ---------------------------------------------------------------- Pages de texte
def text_page(filename, title, intro, sections, description):
    parts = [f"<h1>{e(title)}</h1>", f'<p class="intro">{intro}</p>']
    for h, content in sections:
        parts.append(f"<h2>{e(h)}</h2>")
        parts.append(content)
    page(filename, f"{title} · {BRAND}", description, '<article class="page">\n' + "\n".join(parts) + "\n</article>")


def build_texts():
    seller = todo("dénomination, forme juridique, adresse du siège, SIREN")
    mail = todo("adresse e-mail de contact")

    text_page("livraison-retours.html", "Livraison et retours",
              "La livraison est offerte en France. Vous avez 14 jours pour changer d'avis.", [
        ("Livraison", f"""<table><tr><th>Destination</th><th>Délai</th><th>Prix</th></tr>
<tr><td>France métropolitaine</td><td>7 à 12 jours ouvrés</td><td>Offerte</td></tr></table>
<p>Le délai court à partir de la confirmation de la commande. Un e-mail avec le numéro de suivi est envoyé à l'expédition.</p>
<p>Si un colis n'est pas arrivé dans le délai annoncé, écrivez-nous : nous le retrouvons, le renvoyons ou le remboursons.</p>"""),
        ("Retours", f"""<p>Vous disposez de 14 jours après la réception pour nous informer que vous souhaitez renvoyer un objet, sans avoir à donner de raison. C'est votre droit de rétractation.</p>
<ul><li>Écrivez-nous à {mail} avec votre numéro de commande.</li>
<li>Renvoyez l'objet, non utilisé et dans son emballage, dans les 14 jours qui suivent votre demande.</li>
<li>Nous vous remboursons le prix payé dans les 14 jours suivant votre demande ; nous pouvons attendre d'avoir reçu l'objet ou la preuve de son expédition.</li></ul>
<p>Frais de retour : {todo("à la charge du client ou de la boutique")}. Adresse de retour : {todo("adresse")}.</p>"""),
        ("Objet abîmé ou défectueux", f"""<p>Envoyez une photo à {mail}. Nous remplaçons ou remboursons l'objet, sans frais pour vous.</p>
<p>Tous les objets bénéficient de la garantie légale de conformité pendant deux ans à compter de la livraison, et de la garantie des vices cachés.</p>"""),
    ], "Livraison offerte en France sous 7 à 12 jours ouvrés, retours sous 14 jours : les conditions de Square desk.")

    text_page("cgv.html", "Conditions générales de vente",
              f"Ces conditions s'appliquent à toute commande passée sur la boutique {BRAND}. Version du {todo('date de mise en ligne')}.", [
        ("Vendeur", f"<p>{seller}. Contact : {mail}.</p>"),
        ("Produits et prix", f"""<p>Les objets sont décrits et photographiés le plus fidèlement possible. Le bois est une matière naturelle : la teinte et le veinage varient d'un exemplaire à l'autre.</p>
<p>Les prix sont indiqués en euros, toutes taxes comprises. {todo("régime de TVA : TVA incluse, ou « TVA non applicable, art. 293 B du CGI »")}. La livraison en France métropolitaine est offerte. Le prix applicable est celui affiché au moment de la commande.</p>"""),
        ("Commande et paiement", f"""<p>La commande est enregistrée après validation du panier et paiement complet. Un e-mail de confirmation récapitule la commande.</p>
<p>Moyens de paiement acceptés : {todo("carte bancaire, autres moyens")}. Le paiement est traité par {todo("prestataire de paiement")} ; nous ne conservons aucune donnée de carte.</p>"""),
        ("Livraison", """<p>Les commandes sont livrées en France métropolitaine sous 7 à 12 jours ouvrés, à l'adresse indiquée lors de la commande. En cas de retard de plus de 7 jours après le délai annoncé, vous pouvez annuler la commande et être remboursé.</p>"""),
        ("Droit de rétractation", f"""<p>Vous disposez de 14 jours à compter de la réception pour vous rétracter, sans motif. Informez-nous par écrit à {mail}, puis renvoyez l'objet dans les 14 jours. Le remboursement, frais de livraison initiaux compris, intervient dans les 14 jours suivant votre demande ; il peut être différé jusqu'à la réception de l'objet ou de la preuve de son expédition.</p>
<p>Frais de retour : {todo("à la charge du client ou de la boutique")}.</p>"""),
        ("Garanties", """<p>Le vendeur est tenu de la garantie légale de conformité (articles L. 217-3 et suivants du Code de la consommation) pendant deux ans à compter de la délivrance du bien, et de la garantie des vices cachés (articles 1641 à 1649 du Code civil).</p>
<p>En cas de défaut de conformité, vous pouvez demander la réparation ou le remplacement de l'objet, ou, à défaut, une réduction du prix ou le remboursement.</p>"""),
        ("Réclamations et médiation", f"""<p>Toute réclamation peut être adressée à {mail}. Si aucune solution n'est trouvée, vous pouvez saisir gratuitement le médiateur de la consommation : {todo("nom et adresse du médiateur")}.</p>"""),
        ("Droit applicable", "<p>Les présentes conditions sont soumises au droit français.</p>"),
    ], "Conditions générales de vente de la boutique Square desk.")

    text_page("mentions-legales.html", "Mentions légales", "Qui édite et héberge ce site.", [
        ("Éditeur", f"<p>{seller}.</p><p>Directeur de la publication : {todo('nom')}. Contact : {mail}.</p>"),
        ("Hébergeur", f"<p>{todo('nom, adresse et téléphone de l’hébergeur')}.</p>"),
        ("Propriété intellectuelle", f"<p>Les textes, les images et la marque {BRAND} ne peuvent pas être reproduits sans autorisation.</p>"),
    ], "Mentions légales de la boutique Square desk.")

    text_page("confidentialite.html", "Confidentialité",
              "Ce que nous faisons de vos données, et ce que nous n'en faisons pas.", [
        ("Responsable du traitement", f"<p>{seller}. Contact : {mail}.</p>"),
        ("Données collectées", """<table><tr><th>Donnée</th><th>Pourquoi</th><th>Durée</th></tr>
<tr><td>Nom, adresse, e-mail, téléphone</td><td>Préparer, livrer et suivre votre commande (exécution du contrat)</td><td>Durée de la relation, puis 3 ans</td></tr>
<tr><td>Factures</td><td>Obligation comptable</td><td>10 ans</td></tr>
<tr><td>Messages que vous nous envoyez</td><td>Vous répondre</td><td>3 ans</td></tr></table>
<p>Le contenu du panier est gardé dans votre navigateur, sur votre appareil ; il n'est pas envoyé à un serveur tant que vous ne commandez pas.</p>"""),
        ("Cookies", f"""<p>Ce site ne dépose aucun cookie publicitaire ni de mesure d'audience. Les polices sont hébergées sur le site : aucun appel à un service tiers n'est fait à l'affichage des pages.</p>
<p>{todo("à mettre à jour si un outil de mesure, un pixel publicitaire ou un module de paiement est ajouté")}</p>"""),
        ("Destinataires", f"<p>Vos données sont transmises aux seuls prestataires nécessaires à la commande : paiement, transport, envoi des e-mails. {todo('liste des prestataires et pays')}.</p>"),
        ("Vos droits", f"""<p>Vous pouvez demander l'accès à vos données, leur rectification, leur effacement, la limitation de leur traitement ou leur portabilité, et vous opposer à leur utilisation, en écrivant à {mail}.</p>
<p>Si la réponse ne vous satisfait pas, vous pouvez saisir la CNIL (cnil.fr).</p>"""),
    ], "Politique de confidentialité de la boutique Square desk.")

    text_page("contact.html", "Contact", "Une question sur un objet, une commande ou un délai : nous répondons par e-mail.", [
        ("Nous écrire", f"<p>{mail}</p><p>Pour une commande en cours, indiquez son numéro : la réponse sera plus rapide.</p>"),
        ("Avant d'écrire", """<p>Les délais, les retours et les garanties sont détaillés sur la page <a href="livraison-retours.html">Livraison et retours</a>.</p>"""),
    ], "Contacter Square desk.")

    page("404.html", f"Page introuvable · {BRAND}", "Cette page n'existe pas.",
         '<article class="page" style="text-align:center"><h1>Cette page n\'existe pas.</h1>'
         '<p class="intro" style="margin:0 auto 32px">L\'adresse a peut-être changé.</p>'
         '<a class="cta inline caps" href="boutique.html" style="border-bottom:1px solid var(--ink)">Voir la boutique</a></article>', noindex=True)


# ---------------------------------------------------------------- Catalogue pour le panier
def build_catalogue():
    products, skus = {}, {}
    for p in PRODUCTS:
        products[p["slug"]] = {
            "slug": p["slug"], "name": p["name"],
            "variants": [{"id": v["id"], "name": v["name"], "image": IMG + v["image"] + ".jpg"} for v in p["variants"]],
            "formats": [{"id": f["id"], "name": f["name"], "price": numeric_price(p["slug"], f["id"])} for f in p["formats"]],
        }
        for v in p["variants"]:
            for f in p["formats"]:
                duo = f["id"] == "duo"
                option = v["name"] + (" · deux supports" if duo else "")
                query = f'?bois={v["id"]}' + ("&format=duo" if duo else "") if len(p["variants"]) > 1 or duo else ""
                skus[f'{p["slug"]}.{v["id"]}.{f["id"]}'] = {
                    "name": "Le Duo Square" if duo else p["name"], "option": option, "price": numeric_price(p["slug"], f["id"]),
                    "image": IMG + v["image"] + "-800.jpg", "url": p["slug"] + ".html" + query,
                }
    js = ("/* Généré par build.py : ne pas modifier à la main. */\n"
          "window.SQ_CATALOGUE = " + json.dumps({"products": products, "skus": skus}, ensure_ascii=False, indent=1) + ";\n"
          "window.SQ_CONFIG = " + json.dumps({"checkout": CHECKOUT, "assurance": ASSURE}, ensure_ascii=False) + ";\n")
    with open(os.path.join(HERE, "assets/catalogue.js"), "w", encoding="utf-8") as f:
        f.write(js)
    with open(os.path.join(HERE, "assets/favicon.svg"), "w", encoding="utf-8") as f:
        f.write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#141414"/>'
                '<rect x="9" y="9" width="14" height="14" fill="none" stroke="#fff" stroke-width="2"/></svg>\n')
    print("ok catalogue.js", len(skus), "références")


if __name__ == "__main__":
    build_catalogue()
    build_home()
    build_shop()
    build_support()
    for prod in PRODUCTS:
        if prod["slug"] != "support-square":
            build_product(prod)
    build_cart()
    build_texts()
