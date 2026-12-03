/**
 * OWNER: issue #5. POST /api/negotiations
 * StartNegotiationRequest -> StartNegotiationResponse (src/lib/contract.ts).
 */
import type { StartNegotiationRequest, StartNegotiationResponse } from "@/lib/contract";
import { errorResponse, readJsonBody, startNegotiation } from "@/features/negotiation";

export async function POST(request: Request): Promise<Response> {
  try {
    const input = (await readJsonBody(request)) as StartNegotiationRequest;
    const body: StartNegotiationResponse = { view: await startNegotiation(input) };
    return Response.json(body, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
