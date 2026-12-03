/**
 * OWNER: issue #3. GET /api/pricing/report
 * -> GetPricingReportResponse (src/lib/contract.ts).
 * Thin route: call `getLatestReport` from @/features/daily-pricing.
 */
import { notImplemented } from "@/lib/http";

export async function GET(): Promise<Response> {
  return notImplemented(3, "The daily report");
}
