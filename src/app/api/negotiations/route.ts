/**
 * OWNER: issue #5. POST /api/negotiations
 * StartNegotiationRequest -> StartNegotiationResponse (src/lib/contract.ts).
 * Thin route: call `startNegotiation` from @/features/negotiation.
 */
import { notImplemented } from "@/lib/http";

export async function POST(): Promise<Response> {
  return notImplemented(5, "Starting a negotiation");
}
