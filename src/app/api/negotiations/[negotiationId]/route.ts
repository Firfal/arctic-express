/**
 * OWNER: issue #5. GET /api/negotiations/[negotiationId]
 * -> GetNegotiationResponse (src/lib/contract.ts). The widget polls this to
 * show new messages and the paid state.
 */
import type { GetNegotiationResponse } from "@/lib/contract";
import { jsonError } from "@/lib/http";
import { errorResponse, getNegotiation } from "@/features/negotiation";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ negotiationId: string }> },
): Promise<Response> {
  try {
    const { negotiationId } = await params;
    const view = await getNegotiation(negotiationId);
    if (!view) return jsonError(404, "not_found", "Unknown negotiation.");
    const body: GetNegotiationResponse = { view };
    return Response.json(body);
  } catch (error) {
    return errorResponse(error);
  }
}
