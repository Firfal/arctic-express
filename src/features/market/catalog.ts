import { getDb, newId, nowIso } from "@/lib/db";
import { listProducts } from "@/lib/db/products";
import type { Product, Store } from "@/lib/contract";
import { extractEurPrice, textLabel } from "./extract";
import { createKeenable, fetchPages, sellerName, sourceUrl, urlKey } from "./keenable";

export class MarketInputError extends Error {}

type Catalog = { store: Store; products: Product[] };

function storedCatalog(url: string): Catalog | null {
  const db = getDb();
  const store = db.prepare("SELECT id, name, url, created_at AS createdAt FROM stores WHERE url = ?")
    .get(url) as Store | undefined;
  if (!store) return null;
  return { store, products: listProducts(db).filter((product) => product.storeId === store.id) };
}

export async function readStoreCatalog(storeUrl: string): Promise<Catalog> {
  const url = sourceUrl(storeUrl);
  if (!url) throw new MarketInputError("Enter an HTTP or HTTPS store URL.");
  const existing = storedCatalog(url);
  if (existing) return existing;

  const client = createKeenable();
  const home = await fetchPages(client, [url]);
  const page = home.get(urlKey(url));
  if (!page?.content) throw new MarketInputError("Keenable could not read the store URL.");

  // Prefer a product supplied directly; otherwise discover product links in this store.
  const productPath = /\/(?:products?|product-detail|p)\//i;
  const links = [...page.content.matchAll(/\]\(([^\s)]+)\)/g)]
    .flatMap((match) => match[1] ? [sourceUrl(match[1], url)] : [])
    .filter((link): link is string => link !== null && sellerName(link) === sellerName(url) &&
      productPath.test(new URL(link).pathname));
  const productUrls = productPath.test(new URL(url).pathname) ? [url]
    : [...new Map(links.map((link) => [urlKey(link), link])).values()].slice(0, 3);

  const pages = productUrls[0] === url ? home : await fetchPages(client, productUrls);
  const createdAt = nowIso();
  const store: Store = { id: newId("store"), name: sellerName(url), url, createdAt };
  const products = (await Promise.all(productUrls.map(async (productUrl): Promise<Product | null> => {
    const listing = pages.get(urlKey(productUrl));
    const name = textLabel(listing?.title ?? "");
    if (!name || !listing?.content) return null;
    const price = await extractEurPrice(listing.content);
    if (!("priceCents" in price) || price.priceCents < 100) return null;
    return {
      id: newId("prod"), storeId: store.id, name, description: "", imageUrl: null,
      listPriceCents: price.priceCents, currency: "EUR", creemProductId: null, updatedAt: createdAt,
    };
  }))).filter((product) => product !== null);

  if (!products.length) throw new MarketInputError("No readable product pages with EUR prices were found at this store.");

  const db = getDb();
  return db.transaction(() => {
    const concurrent = storedCatalog(url);
    if (concurrent) return concurrent;
    db.prepare("INSERT INTO stores (id, name, url, created_at) VALUES (?, ?, ?, ?)")
      .run(store.id, store.name, store.url, store.createdAt);
    const insert = db.prepare(
      "INSERT INTO products (id, store_id, name, description, list_price_cents, currency, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    for (const product of products) {
      insert.run(product.id, store.id, product.name, product.description, product.listPriceCents, product.currency, product.updatedAt);
    }
    return { store, products };
  })();
}
