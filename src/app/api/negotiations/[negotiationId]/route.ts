/**
 * OWNER: issue #5. GET /api/negotiations/[negotiationId]
 * -> GetNegotiationResponse (src/lib/contract.ts). The widget polls this to
 * show new messages and the paid state.
 */
import type { GetNegotiationResponse } from "@/lib/contract";
import { jsonError } from "@/lib/http";
import { authenticateWidget, errorResponse, getNegotiation, rateLimitWidget } from "@/features/negotiation";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ negotiationId: string }> },
): Promise<Response> {
  try {
    const limited = rateLimitWidget(request);
    if (limited) return limited;
    const { negotiationId } = await params;
    const denied = authenticateWidget(request, negotiationId);
    if (denied) return denied;
    const view = await getNegotiation(negotiationId);
    if (!view) return jsonError(404, "not_found", "Unknown negotiation.");
    const body: GetNegotiationResponse = { view };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
