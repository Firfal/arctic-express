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
  const reader = request.body?.getReader();
  if (!reader) throw new NegotiationError("bad_request", "The body must be JSON.");

  const decoder = new TextDecoder();
  let raw = "";
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 16_384) {
        void reader.cancel().catch(() => undefined);
        throw new NegotiationError("bad_request", "The request body is too large.");
      }
      raw += decoder.decode(value, { stream: true });
    }
    return JSON.parse(raw + decoder.decode()) as unknown;
  } catch (error) {
    if (error instanceof NegotiationError) throw error;
    throw new NegotiationError("bad_request", "The body must be JSON.");
  } finally {
    reader.releaseLock();
  }
}

export function errorResponse(error: unknown): Response {
  if (error instanceof NegotiationError) {
    return jsonError(error.code === "not_found" ? 404 : 400, error.code, error.message);
  }
  if (error instanceof ModelNotConfiguredError) return jsonError(503, "internal", error.message);
  if (error instanceof NotImplementedError) return jsonError(501, "not_implemented", error.message, error.issue);
  if (error instanceof Error && error.message === "http negotiation message cap reached") {
    return jsonError(429, "rate_limited", "Negotiation message limit reached.");
  }
  console.error("[negotiation] unexpected error:", error);
  return jsonError(500, "internal", "The negotiation could not be processed. Try again.");
}
