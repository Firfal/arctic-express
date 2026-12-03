/**
 * OWNER: issue #8. POST /api/creem/webhook, called by Creem.
 * Raw body + `creem-signature` header -> CreemWebhookResponse (src/lib/contract.ts).
 * Thin route: read `await request.text()` (not .json(): the signature is over
 * the raw body) and call `handleCreemWebhook` from @/features/checkout.
 */
import { handleCreemWebhook, CheckoutError } from "@/features/checkout";
import { jsonError } from "@/lib/http";

export async function POST(request: Request): Promise<Response> {
  try {
    const rawBody = await request.text();
    const result = await handleCreemWebhook(rawBody, request.headers.get("creem-signature"));
    return Response.json(result);
  } catch (error) {
    if (error instanceof CheckoutError) {
      return jsonError(error.status, error.code, error.message);
    }
    return jsonError(500, "internal", "Unable to process the Creem webhook.");
  }
}
