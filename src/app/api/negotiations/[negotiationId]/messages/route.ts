/**
 * OWNER: issue #5. POST /api/negotiations/[negotiationId]/messages
 * PostMessageRequest -> PostMessageResponse (src/lib/contract.ts).
 */
import type { PostMessageRequest, PostMessageResponse } from "@/lib/contract";
import { authenticateWidget, errorResponse, postBuyerMessage, rateLimitWidget, readJsonBody } from "@/features/negotiation";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ negotiationId: string }> },
): Promise<Response> {
  try {
    const limited = rateLimitWidget(request);
    if (limited) return limited;
    const { negotiationId } = await params;
    const denied = authenticateWidget(request, negotiationId);
    if (denied) return denied;
    const input = (await readJsonBody(request)) as PostMessageRequest;
    const body: PostMessageResponse = { view: await postBuyerMessage(negotiationId, input) };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
