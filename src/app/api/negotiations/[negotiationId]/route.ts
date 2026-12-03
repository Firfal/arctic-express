/**
 * OWNER: issue #5. GET /api/negotiations/[negotiationId]
 * -> GetNegotiationResponse (src/lib/contract.ts). The widget polls this to
 * show new messages and the paid state.
 * Thin route: call `getNegotiation` from @/features/negotiation.
 */
import { notImplemented } from "@/lib/http";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ negotiationId: string }> },
): Promise<Response> {
  await params;
  return notImplemented(5, "Reading a negotiation");
}
