/**
 * Reading and saving a product's pricing rules (issue #11). Server-only.
 * The only file that queries the `pricing_rules` table.
 *
 * Who may import this file: the admin dashboard (#4), the daily pricing job
 * (#3) and ./guard.ts. Buyer-facing code must not (ESLint blocks it).
 */
import "server-only";
import { getDb, nowIso, type Db } from "@/lib/db";
import { computeFloorCents, type PricingRules } from "./floor";

interface RulesRow {
  production_cost_cents: number;
  shipping_cost_cents: number;
  min_margin_cents: number;
}

export function getPricingRules(productId: string, db: Db = getDb()): PricingRules | null {
  const row = db
    .prepare(
      "SELECT production_cost_cents, shipping_cost_cents, min_margin_cents FROM pricing_rules WHERE product_id = ?",
    )
    .get(productId) as RulesRow | undefined;
  if (!row) return null;
  return {
    productionCostCents: row.production_cost_cents,
    shippingCostCents: row.shipping_cost_cents,
    minMarginCents: row.min_margin_cents,
  };
}

/**
 * Create or replace the rules of a product, keeping its list price. Throws on
 * invalid numbers, on an unknown product, and when the new floor would be
 * above the current list price (use saveRulesAndListPrice to move both).
 */
export function savePricingRules(productId: string, rules: PricingRules, db: Db = getDb()): void {
  computeFloorCents(rules); // validates
  db.prepare(
    `INSERT INTO pricing_rules (product_id, production_cost_cents, shipping_cost_cents, min_margin_cents, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (product_id) DO UPDATE SET
       production_cost_cents = excluded.production_cost_cents,
       shipping_cost_cents = excluded.shipping_cost_cents,
       min_margin_cents = excluded.min_margin_cents,
       updated_at = excluded.updated_at`,
  ).run(productId, rules.productionCostCents, rules.shippingCostCents, rules.minMarginCents, nowIso());
}

/**
 * Save rules and a list price together, all or nothing. This is what the admin
 * dashboard (#4) calls: it is the only way to raise the floor above the
 * current list price. Throws if the list price is under the new floor.
 */
export function saveRulesAndListPrice(
  productId: string,
  rules: PricingRules,
  listPriceCents: number,
  db: Db = getDb(),
): void {
  db.transaction(() => {
    const current = db.prepare("SELECT list_price_cents FROM products WHERE id = ?").get(productId) as
      | { list_price_cents: number }
      | undefined;
    if (!current) throw new Error("Unknown product.");
    const setListPrice = () =>
      db
        .prepare("UPDATE products SET list_price_cents = ?, updated_at = ? WHERE id = ?")
        .run(listPriceCents, nowIso(), productId);
    // The database checks the floor after each statement, so the order matters:
    // going up, the price moves first; going down, the rules move first.
    if (listPriceCents >= current.list_price_cents) {
      setListPrice();
      savePricingRules(productId, rules, db);
    } else {
      savePricingRules(productId, rules, db);
      setListPrice();
    }
  })();
}
