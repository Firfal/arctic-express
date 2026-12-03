/**
 * OWNER: issue #5. POST /api/negotiations
 * StartNegotiationRequest -> StartNegotiationResponse (src/lib/contract.ts).
 */
import type { StartNegotiationRequest, StartNegotiationResponse } from "@/lib/contract";
import { errorResponse, issueWidgetToken, rateLimitWidget, readJsonBody, startNegotiation } from "@/features/negotiation";

export async function POST(request: Request): Promise<Response> {
  try {
    const limited = rateLimitWidget(request, true);
    if (limited) return limited;
    const input = (await readJsonBody(request)) as StartNegotiationRequest;
    const view = await startNegotiation(input);
    const body: StartNegotiationResponse = { view, token: issueWidgetToken(view.negotiation.id) };
    return Response.json(body, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
