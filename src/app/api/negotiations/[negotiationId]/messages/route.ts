/**
 * OWNER: issue #5. POST /api/negotiations/[negotiationId]/messages
 * PostMessageRequest -> PostMessageResponse (src/lib/contract.ts).
 * Thin route: call `postBuyerMessage` from @/features/negotiation.
 */
import { notImplemented } from "@/lib/http";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ negotiationId: string }> },
): Promise<Response> {
  await params;
  return notImplemented(5, "Answering a buyer message");
}
