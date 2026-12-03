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

/** Create or replace the rules of a product. Throws on invalid numbers or unknown product. */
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
