/**
 * The floor computation (issue #11). Pure functions, server-only.
 *
 *   floor = production cost + shipping cost + minimum margin   (integer cents)
 *
 * Who may import this file: the admin dashboard (#4), the daily pricing job
 * (#3) and ./guard.ts. Buyer-facing code (negotiation, widget, MCP, checkout)
 * must not: ESLint blocks it. It asks `judgeOffer` in ./guard.ts instead and
 * gets "accepted" or "refused", nothing more.
 */
import "server-only";
import { MIN_CHECKOUT_PRICE_CENTS, type Cents, type PriceVerdict } from "@/lib/contract";

/** The merchant's secret numbers for one product. Never leaves the server. */
export interface PricingRules {
  productionCostCents: Cents;
  shippingCostCents: Cents;
  minMarginCents: Cents;
}

function isCents(value: unknown): value is Cents {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Throws if a rule is not a non-negative integer: a broken rule must never produce a floor. */
export function computeFloorCents(rules: PricingRules): Cents {
  const { productionCostCents, shippingCostCents, minMarginCents } = rules;
  if (!isCents(productionCostCents) || !isCents(shippingCostCents) || !isCents(minMarginCents)) {
    throw new Error("Pricing rules must be non-negative integer cents.");
  }
  const floor = productionCostCents + shippingCostCents + minMarginCents;
  if (!Number.isSafeInteger(floor)) throw new Error("Pricing rules are too large.");
  return floor;
}

/**
 * Is this price per unit acceptable? Answers only "accepted" or "refused".
 * Fails closed: no rules, broken rules, a price that is not a positive
 * integer, or a price under what the checkout can charge are all refused.
 */
export function judgePrice(rules: PricingRules | null, unitPriceCents: unknown): PriceVerdict {
  if (rules === null) return "refused";
  if (!isCents(unitPriceCents) || unitPriceCents < MIN_CHECKOUT_PRICE_CENTS) return "refused";
  let floor: Cents;
  try {
    floor = computeFloorCents(rules);
  } catch {
    return "refused";
  }
  return unitPriceCents >= floor ? "accepted" : "refused";
}

/**
 * For the daily pricing job (#3): the list price to apply when the market
 * suggests `candidateCents`. Never below the floor, even when competitors are cheaper.
 */
export function clampToFloor(rules: PricingRules, candidateCents: Cents): Cents {
  if (!isCents(candidateCents)) throw new Error("A price must be non-negative integer cents.");
  return Math.max(candidateCents, computeFloorCents(rules));
}
