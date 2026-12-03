/**
 * OWNER: issue #8. POST /api/creem/webhook, called by Creem.
 * Raw body + `creem-signature` header -> CreemWebhookResponse (src/lib/contract.ts).
 * Thin route: read the raw body as text (not .json(): the signature is over
 * the raw body), refuse it past 1 MB, and call `handleCreemWebhook` from
 * @/features/checkout.
 */
import { handleCreemWebhook, CheckoutError } from "@/features/checkout";
import { jsonError } from "@/lib/http";

/** Creem events are a few kilobytes; anything near this is not a Creem event. */
const MAX_BODY_BYTES = 1024 * 1024;

/** Reads the body as text, or returns null as soon as it passes the limit. */
async function readLimitedBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function POST(request: Request): Promise<Response> {
  try {
    const rawBody = await readLimitedBody(request);
    if (rawBody === null) return jsonError(413, "bad_request", "Webhook payload is too large.");
    const result = await handleCreemWebhook(rawBody, request.headers.get("creem-signature"));
    return Response.json(result);
  } catch (error) {
    if (error instanceof CheckoutError) {
      return jsonError(error.status, error.code, error.message);
    }
    return jsonError(500, "internal", "Unable to process the Creem webhook.");
  }
}
