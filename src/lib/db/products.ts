/**
 * Public catalog reads (issue #11). Shared by every feature so that nobody
 * rewrites the row mapping. Returns the public `Product`: this file never
 * touches `pricing_rules`.
 */
import "server-only";
import type { Product } from "@/lib/contract";
import { getDb, type Db } from "./index";

interface ProductRow {
  id: string;
  store_id: string;
  name: string;
  description: string;
  image_url: string | null;
  list_price_cents: number;
  currency: "EUR";
  creem_product_id: string | null;
  updated_at: string;
}

const COLUMNS =
  "id, store_id, name, description, image_url, list_price_cents, currency, creem_product_id, updated_at";

function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    storeId: row.store_id,
    name: row.name,
    description: row.description,
    imageUrl: row.image_url,
    listPriceCents: row.list_price_cents,
    currency: row.currency,
    creemProductId: row.creem_product_id,
    updatedAt: row.updated_at,
  };
}

export function listProducts(db: Db = getDb()): Product[] {
  const rows = db.prepare(`SELECT ${COLUMNS} FROM products ORDER BY name`).all() as ProductRow[];
  return rows.map(toProduct);
}

export function getProduct(productId: string, db: Db = getDb()): Product | null {
  const row = db.prepare(`SELECT ${COLUMNS} FROM products WHERE id = ?`).get(productId) as
    | ProductRow
    | undefined;
  return row ? toProduct(row) : null;
}
