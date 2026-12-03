import { getMarketBrief } from "@/features/market";
import type { GetMarketBriefResponse } from "@/lib/contract";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ productId: string }> },
): Promise<Response> {
  const { productId } = await params;
  return Response.json({ brief: await getMarketBrief(productId) } satisfies GetMarketBriefResponse);
}
