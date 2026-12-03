/**
 * OWNER: issue #3. POST /api/pricing/run (the "run now" button)
 * no body -> RunPricingResponse (src/lib/contract.ts).
 * Merchant only. No CORS header on purpose: see docs/CONTRACT.md.
 */
import { runDailyPricing } from "@/features/daily-pricing";
import type { RunPricingResponse } from "@/lib/contract";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(): Promise<Response> {
  try {
    const body: RunPricingResponse = { report: await runDailyPricing() };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return jsonError(500, "internal", "The pricing run failed. Try again.");
  }
}
