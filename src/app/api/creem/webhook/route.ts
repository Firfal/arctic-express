/**
 * OWNER: issue #8. POST /api/creem/webhook, called by Creem.
 * Raw body + `creem-signature` header -> CreemWebhookResponse (src/lib/contract.ts).
 * Thin route: read `await request.text()` (not .json(): the signature is over
 * the raw body) and call `handleCreemWebhook` from @/features/checkout.
 */
import { notImplemented } from "@/lib/http";

export async function POST(): Promise<Response> {
  return notImplemented(8, "The Creem webhook");
}
