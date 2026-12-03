/**
 * Shared by the three negotiation routes (issue #5): body parsing and the
 * mapping from engine errors to the `ApiError` shape. No detail of an
 * unexpected error is sent to the buyer.
 */
import "server-only";
import { jsonError, NotImplementedError } from "@/lib/http";
import { NegotiationError } from "./engine";
import { ModelNotConfiguredError } from "./model";

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new NegotiationError("bad_request", "The body must be JSON.");
  }
}

export function errorResponse(error: unknown): Response {
  if (error instanceof NegotiationError) {
    return jsonError(error.code === "not_found" ? 404 : 400, error.code, error.message);
  }
  if (error instanceof ModelNotConfiguredError) return jsonError(503, "internal", error.message);
  if (error instanceof NotImplementedError) return jsonError(501, "not_implemented", error.message, error.issue);
  console.error("[negotiation] unexpected error:", error);
  return jsonError(500, "internal", "The negotiation could not be processed. Try again.");
}
