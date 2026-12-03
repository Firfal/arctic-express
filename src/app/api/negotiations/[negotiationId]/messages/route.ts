/**
 * OWNER: issue #5. POST /api/negotiations/[negotiationId]/messages
 * PostMessageRequest -> PostMessageResponse (src/lib/contract.ts).
 */
import type { PostMessageRequest, PostMessageResponse } from "@/lib/contract";
import { errorResponse, postBuyerMessage, readJsonBody } from "@/features/negotiation";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ negotiationId: string }> },
): Promise<Response> {
  try {
    const { negotiationId } = await params;
    const input = (await readJsonBody(request)) as PostMessageRequest;
    const body: PostMessageResponse = { view: await postBuyerMessage(negotiationId, input) };
    return Response.json(body);
  } catch (error) {
    return errorResponse(error);
  }
}
