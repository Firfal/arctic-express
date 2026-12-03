/**
 * OWNER: issue #8, Creem checkout at the negotiated price and webhook.
 *
 * Belongs here: the Creem client, creating products in the Creem test store
 * (`products.creem_product_id`), creating the checkout with `custom_price`
 * for a pending deal (`deals.creem_checkout_id`, `deals.checkout_url`), and
 * handling the `checkout.completed` webhook.
 *
 * Rules:
 * - Only the server creates a payment link. The price comes from the deal
 *   row, never from a request body or from model text.
 * - createCheckoutForDeal is safe to call twice: same deal, same checkout.
 * - Webhook: check the signature on the raw body before parsing; record the
 *   event id in `webhook_events` so a replay changes nothing; then, in one
 *   transaction, mark the deal paid (`UPDATE … WHERE status = 'pending'`), set
 *   the negotiation to `paid` and insert a `payment_confirmed` system message.
 *
 * The exported shape is `CheckoutService` in src/lib/contract.ts.
 * #5 calls createCheckoutForDeal; the webhook route calls handleCreemWebhook.
 */
import "server-only";
import type { CheckoutService } from "@/lib/contract";
import { NotImplementedError } from "@/lib/http";

const ISSUE = 8;

export const createCheckoutForDeal: CheckoutService["createCheckoutForDeal"] = async () => {
  throw new NotImplementedError(ISSUE, "Creating the Creem checkout");
};

export const handleCreemWebhook: CheckoutService["handleCreemWebhook"] = async () => {
  throw new NotImplementedError(ISSUE, "The Creem webhook");
};
