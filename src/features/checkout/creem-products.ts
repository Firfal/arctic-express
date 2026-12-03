/**
 * Links the local demo products to their Creem test products, without ever
 * creating a second Creem product for the same local product.
 *
 * `npm run db:reset` clears `products.creem_product_id`, so the local id is not
 * a reliable memory. The stable key is Creem's `external_id`: the product is
 * looked up by it first and reused; it is created only when Creem has none.
 */
import "server-only";
import type { Creem } from "creem";
import type { Db } from "@/lib/db";

export type CreemProductsClient = Pick<Creem, "products">;

export const creemExternalId = (localProductId: string) => `arctic-express-${localProductId}`;

interface LocalProduct {
  id: string;
  name: string;
  description: string;
  list_price_cents: number;
  currency: string;
  creem_product_id: string | null;
}

export interface LinkedProduct {
  productId: string;
  creemProductId: string;
  outcome: "already_linked" | "reused" | "created";
}

export async function linkCreemProducts(db: Db, creem: CreemProductsClient): Promise<LinkedProduct[]> {
  const products = db
    .prepare("SELECT id, name, description, list_price_cents, currency, creem_product_id FROM products ORDER BY id")
    .all() as LocalProduct[];
  const linked: LinkedProduct[] = [];

  for (const product of products) {
    if (product.creem_product_id) {
      linked.push({ productId: product.id, creemProductId: product.creem_product_id, outcome: "already_linked" });
      continue;
    }
    const externalId = creemExternalId(product.id);
    const found = await creem.products.search({ externalId });
    // The filter is an exact match, but the answer is checked again: reusing the
    // wrong product would sell another item at this product's negotiated price.
    const existing = found.result.items.find((item) => item.externalId === externalId);

    let creemProductId: string;
    let outcome: LinkedProduct["outcome"];
    if (existing) {
      creemProductId = existing.id;
      outcome = "reused";
    } else {
      const created = await creem.products.create({
        createProductRequestEntity: {
          name: product.name,
          description: product.description,
          price: product.list_price_cents,
          currency: "EUR",
          billingType: "onetime",
          externalId,
        },
      });
      creemProductId = created.result.id;
      outcome = "created";
    }

    db.prepare("UPDATE products SET creem_product_id = ? WHERE id = ? AND creem_product_id IS NULL")
      .run(creemProductId, product.id);
    linked.push({ productId: product.id, creemProductId, outcome });
  }
  return linked;
}
