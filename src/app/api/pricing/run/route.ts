/**
 * OWNER: issue #3. POST /api/pricing/run (the "run now" button)
 * no body -> RunPricingResponse (src/lib/contract.ts).
 * Thin route: call `runDailyPricing` from @/features/daily-pricing.
 */
import { notImplemented } from "@/lib/http";

export async function POST(): Promise<Response> {
  return notImplemented(3, "The daily pricing job");
}
