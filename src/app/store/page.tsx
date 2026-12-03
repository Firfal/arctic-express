/**
 * OWNER: issue #6 (chat widget on the demo store page).
 *
 * The demo store: an ordinary product page that knows nothing about
 * negotiation. The only integration is <ChatWidget />, which loads the same
 * embeddable widget a third-party store would install with a script tag.
 *
 *   /store                     first product of the catalog
 *   /store?product=prod_…      another product
 *   &agent=1                   start the scripted buyer agent on load
 *   &reset=1                   forget the saved conversation
 *   &adapter=mock|http         force the widget's backend (default: auto)
 *   &negotiation=neg_…         watch a negotiation opened elsewhere (MCP agent)
 */
import { getDb } from "@/lib/db";
import { listProducts } from "@/lib/db/products";
import { BuyerAgentConsole } from "@/features/widget/BuyerAgentConsole";
import { ChatWidget } from "@/features/widget/ChatWidget";
import { Icon } from "./icons";
import { StoreActions } from "./StoreActions";
import styles from "./store.module.css";

// List prices change with the daily pricing job: always read them fresh.
export const dynamic = "force-dynamic";

const eur = (cents: number) => new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }).format(cents / 100);

function ProductArt({ seed }: { seed: number }) {
  const hue = [285, 60, 300, 40][seed % 4];
  return (
    <svg viewBox="0 0 400 400" role="img" aria-label="Product illustration" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`sky${seed}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={`hsl(${hue} 14% 90%)`} />
          <stop offset="1" stopColor={`hsl(${hue} 12% 95%)`} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#sky${seed})`} />
      <circle cx={290 - seed * 40} cy="110" r="34" fill="#fff" opacity=".8" />
      <path d="M0 300 L90 190 L150 250 L230 140 L320 260 L400 200 L400 400 L0 400Z" fill={`hsl(${hue} 10% 70%)`} />
      <path d="M230 140 L262 183 L240 176 L226 196 L206 172Z" fill="#fff" opacity=".9" />
      <path d="M0 340 L120 270 L210 320 L300 280 L400 330 L400 400 L0 400Z" fill={`hsl(${hue} 8% 32%)`} />
    </svg>
  );
}

export default async function StorePage({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  const { product: wanted } = await searchParams;
  const products = listProducts();
  const store = getDb().prepare("SELECT name FROM stores ORDER BY created_at LIMIT 1").get() as { name: string } | undefined;
  const storeName = store?.name ?? "Demo store";
  const index = Math.max(0, products.findIndex((p) => p.id === wanted));
  const product = products[index];

  if (!product) {
    return (
      <main className={styles.empty}>
        <h1>{storeName}</h1>
        <p>
          The catalog is empty. Run <code>npm run db:seed</code> and reload.
        </p>
      </main>
    );
  }

  return (
    <div className={styles.page}>
      {/* The store's typeface, as in the widget. React hoists this into <head>; the root layout is shared, so it is loaded here. */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;450;500;550;600;650;700&display=swap" precedence="default" />
      <div className={styles.announce}>
        Considered essentials. Made for the everyday. <span>|</span> Complimentary shipping over €100
        <Icon name="arrow-right" size={12} />
      </div>
      <header className={styles.header}>
        <nav className={styles.nav} aria-label="Store collections">
          <span className={styles.navOn}>Base layers</span>
          <span>Footwear</span>
          <span>Outerwear</span>
        </nav>
        <a href="/store" className={styles.wordmark}>
          {storeName}
        </a>
        <div className={styles.tools}>
          <Icon name="search" />
          <Icon name="heart" />
          <Icon name="shopping-bag" />
        </div>
      </header>

      <main className={styles.layout} data-product-id={product.id}>
        <div className={styles.crumbs}>
          <span>Shop</span>
          <span>/</span>
          <span>Winter collection</span>
          <span>/</span>
          <b>{product.name}</b>
        </div>
        <div className={styles.grid}>
          <div className={styles.photo}>
            {product.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={product.imageUrl} alt={product.name} />
            ) : (
              <ProductArt seed={index} />
            )}
            <span className={styles.collection}>THE EVERYDAY COLLECTION</span>
            <span className={styles.count}>01 / 01</span>
          </div>
          <div className={styles.details}>
            <p className={styles.eyebrow}>SOFT BY NATURE. TIMELESS BY DESIGN.</p>
            <h1>{product.name}</h1>
            <p className={styles.price}>{eur(product.listPriceCents)}</p>
            <p className={styles.vat}>Including taxes</p>
            <p className={styles.desc}>{product.description}</p>
            <StoreActions />
            <div className={styles.facts}>
              <span>
                <Icon name="truck" />
                Free shipping over €100
              </span>
              <span>
                <Icon name="rotate-ccw" />
                30-day returns
              </span>
              <span>
                <Icon name="leaf" />
                Made to last
              </span>
            </div>
            <p className={styles.note}>The price is negotiable: talk to our assistant in the chat, or send your own AI agent.</p>
          </div>
        </div>
      </main>

      {products.length > 1 && (
        <section className={styles.more}>
          <h2>More from {storeName}</h2>
          <div className={styles.cards}>
            {products.map((p, i) =>
              p.id === product.id ? null : (
                // A full page load on purpose: the widget reads the product once, like on a real store.
                <a key={p.id} href={`/store?product=${encodeURIComponent(p.id)}`} className={styles.card}>
                  <ProductArt seed={i} />
                  <span>{p.name}</span>
                  <b>{eur(p.listPriceCents)}</b>
                </a>
              ),
            )}
          </div>
        </section>
      )}

      <BuyerAgentConsole productName={product.name} listPriceCents={product.listPriceCents} />
      <ChatWidget productId={product.id} product={product} websiteId={product.storeId} brandName={storeName} />
    </div>
  );
}
