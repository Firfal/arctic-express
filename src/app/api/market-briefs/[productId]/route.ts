/**
 * OWNER: issue #2. GET /api/market-briefs/[productId]
 * -> GetMarketBriefResponse (src/lib/contract.ts).
 * Thin route: call `getMarketBrief` from @/features/market.
 */
import { notImplemented } from "@/lib/http";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ productId: string }> },
): Promise<Response> {
  await params;
  return notImplemented(2, "The market brief");
}
