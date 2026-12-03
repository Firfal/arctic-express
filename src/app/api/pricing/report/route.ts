/**
 * OWNER: issue #3. GET /api/pricing/report
 * -> GetPricingReportResponse (src/lib/contract.ts): the latest report, or
 * null before the first run. It also carries `history`, one summary per run,
 * newest first (an addition to the contract shape, see the pull request).
 * Merchant only. No CORS header on purpose: see docs/CONTRACT.md.
 */
import { getLatestReport, getReportView, type RunSummary } from "@/features/daily-pricing";
import type { GetPricingReportResponse } from "@/lib/contract";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const body: GetPricingReportResponse & { history: RunSummary[] } = {
      report: await getLatestReport(),
      history: getReportView().history,
    };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return jsonError(500, "internal", "Could not load the report.");
  }
}
