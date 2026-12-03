/**
 * OWNER: issue #6 (chat widget on the demo store page).
 *
 * A minimal demo page for the widget, not a store: one product read from the
 * catalog, standing in for a merchant's existing website. The only integration
 * is <ChatWidget />, which loads the same embeddable widget any site installs
 * with a script tag.
 *
 *   /store                     first product of the catalog
 *   /store?product=prod_…      another product
 *   &agent=1                   start the scripted buyer agent on load
 *   &reset=1                   forget the saved conversation
 *   &adapter=mock|http         force the widget's backend (default: http, the real API)
 *   &negotiation=neg_…         watch a negotiation opened elsewhere (MCP agent)
 */
import { getDb } from "@/lib/db";
import { listProducts } from "@/lib/db/products";
import { BuyerAgentConsole } from "@/features/widget/BuyerAgentConsole";
import { ChatWidget } from "@/features/widget/ChatWidget";
import { ProductPhoto } from "./ProductPhoto";
import { TalkPrice } from "./TalkPrice";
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
      {/* The typeface of the widget. React hoists this into <head>; the root layout is shared, so it is loaded here. */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;450;500;550;600;650;700&display=swap" precedence="default" />
      <header className={styles.header}>
        <a href="/store" className={styles.wordmark}>
          {storeName}
        </a>
        <span className={styles.tag}>Widget demo page</span>
      </header>

      <main className={styles.layout} data-product-id={product.id}>
        <div className={styles.photo}>
          {product.imageUrl ? (
            <ProductPhoto src={product.imageUrl} alt={product.name} fallback={<ProductArt seed={index} />} />
          ) : (
            <ProductArt seed={index} />
          )}
        </div>
        <div className={styles.details}>
          <h1>{product.name}</h1>
          <p className={styles.price}>{eur(product.listPriceCents)}</p>
          <p className={styles.desc}>{product.description}</p>
          <TalkPrice />
          <p className={styles.note}>
            This page stands in for a merchant&apos;s existing website. Its only integration is the widget script: the price is negotiable in the chat, by a person or
            by their own AI agent.
          </p>
          {products.length > 1 && (
            <div className={styles.others}>
              <span>Other products</span>
              {products.map((p) =>
                p.id === product.id ? null : (
                  // A full page load on purpose: the widget reads the product once, like on a real site.
                  <a key={p.id} href={`/store?product=${encodeURIComponent(p.id)}`}>
                    {p.name} <b>{eur(p.listPriceCents)}</b>
                  </a>
                ),
              )}
            </div>
          )}
        </div>
      </main>

      <BuyerAgentConsole productName={product.name} listPriceCents={product.listPriceCents} />
      <ChatWidget productId={product.id} product={product} websiteId={product.storeId} brandName={storeName} />
    </div>
  );
}
