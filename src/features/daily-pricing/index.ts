/**
 * OWNER: issue #3, daily pricing job, report and run-now button.
 *
 * Belongs here: the job (refresh competitor prices through
 * `refreshMarketBrief` from @/features/market, move list prices to the
 * market), and the report (tables `pricing_runs`, `price_changes`).
 *
 * The floor: compute the new list price with `clampToFloor` from
 * @/lib/pricing/floor (rules from @/lib/pricing/rules). The database also
 * refuses a list price below the floor, so a mistake fails loudly.
 * Every change is logged with the competitor prices and sources that caused it.
 *
 * The exported shape is `DailyPricingService` in src/lib/contract.ts.
 */
import "server-only";
import type { DailyPricingService } from "@/lib/contract";
import { NotImplementedError } from "@/lib/http";

const ISSUE = 3;

export const runDailyPricing: DailyPricingService["runDailyPricing"] = async () => {
  throw new NotImplementedError(ISSUE, "The daily pricing job");
};

export const getLatestReport: DailyPricingService["getLatestReport"] = async () => {
  throw new NotImplementedError(ISSUE, "The daily report");
};
