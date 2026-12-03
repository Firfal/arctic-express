/**
 * Creem checkout and payment confirmation (issue #8).
 *
 * This module only calls judgeOffer for a verdict. It never reads pricing rules
 * or returns any cost, margin or floor information.
 */
import "server-only";
import { Creem } from "creem";
import { verifyWebhookSignature } from "creem/webhooks";
import type { CheckoutService } from "@/lib/contract";
import { isCreemCheckoutUrl } from "@/lib/creem-checkout-url";
import { getDb, newId, nowIso, type Db } from "@/lib/db";
import { judgeOffer } from "@/lib/pricing/guard";

type CreemClient = Pick<Creem, "checkouts">;

interface DealCheckoutRow {
  id: string;
  negotiation_id: string;
  product_id: string;
  quantity: number;
  agreed_price_cents: number;
  currency: string;
  status: "pending" | "paid";
  creem_checkout_id: string | null;
  checkout_url: string | null;
  creem_product_id: string | null;
}

interface PaymentEvent {
  id?: unknown;
  eventType?: unknown;
  type?: unknown;
  created_at?: unknown;
  object?: unknown;
  data?: unknown;
}

export class CheckoutError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: "bad_request" | "not_found" | "conflict" | "unauthorized" | "internal",
    message: string,
  ) {
    super(message);
    this.name = "CheckoutError";
  }
}

function clientFromEnv(env: NodeJS.ProcessEnv = process.env): CreemClient {
  const apiKey = env.CREEM_TEST_API_KEY || env.CREEM_API_KEY;
  if (!apiKey) throw new CheckoutError(503, "internal", "Creem test credentials are not configured.");
  // Test is fixed in code. The live key and live endpoint are never selected.
  return new Creem({ apiKey, server: "test" });
}

function readDeal(db: Db, dealId: string): DealCheckoutRow | undefined {
  return db
    .prepare(
      `SELECT d.id, d.negotiation_id, d.quantity, d.agreed_price_cents, d.currency,
              d.status, d.creem_checkout_id, d.checkout_url,
              n.product_id, p.creem_product_id
         FROM deals d
         JOIN negotiations n ON n.id = d.negotiation_id
         JOIN products p ON p.id = n.product_id
        WHERE d.id = ?`,
    )
    .get(dealId) as DealCheckoutRow | undefined;
}

function validPrice(row: DealCheckoutRow, db: Db): boolean {
  return judgeOffer({ productId: row.product_id, unitPriceCents: row.agreed_price_cents }, db) === "accepted";
}

function oneTimeClientError(): CheckoutError {
  return new CheckoutError(500, "internal", "Creem checkout could not be created.");
}

function receiptUrl(dealId: string, origin: string | undefined): string | undefined {
  if (!origin) return;
  const url = URL.parse(origin);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) return;
  return new URL(`/deal/${encodeURIComponent(dealId)}`, url.origin).href;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function paidMessage(db: Db, deal: DealCheckoutRow): string {
  const product = db
    .prepare("SELECT name, list_price_cents FROM products WHERE id = ?")
    .get(deal.product_id) as { name: string; list_price_cents: number } | undefined;
  if (!product) throw new CheckoutError(404, "not_found", "The product for this payment was not found.");

  const listTotal = product.list_price_cents * deal.quantity;
  const agreedTotal = deal.agreed_price_cents * deal.quantity;
  const savings = Math.max(0, listTotal - agreedTotal);
  const savingsPercent = listTotal === 0 ? 0 : (savings / listTotal) * 100;
  const euro = (cents: number) => `€${(cents / 100).toFixed(2)}`;
  const units = deal.quantity === 1 ? "1 item" : `${deal.quantity} items`;
  return `Paid — ${units} of ${product.name}. List ${euro(listTotal)}, agreed ${euro(agreedTotal)}; you saved ${euro(savings)} (${savingsPercent.toFixed(1)}%).`;
}

export type PaymentMismatch = "order_missing" | "currency" | "amount" | "discount" | "amount_paid" | "product";

// Creem signs the epoch milliseconds in created_at. Keep its automatic retries within the window.
const EVENT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const EVENT_FUTURE_SKEW_MS = 5 * 60 * 1000;

function productMatches(
  expected: string | null,
  checkoutProduct: unknown,
  orderProduct: unknown,
): boolean {
  const supplied = [checkoutProduct, orderProduct].filter((product) => product !== undefined);
  return Boolean(expected) && supplied.length > 0 && supplied.every(
    (product) => (isRecord(product) ? product.id : product) === expected,
  );
}

/**
 * Compares the order of a `checkout.completed` event with the agreed deal.
 *
 * Creem's `order.amount` is the order total in the product's currency, in
 * cents, before tax and before any discount (docs.creem.io/code/webhooks:
 * amount 1000, tax_amount 210, amount_paid 1210). It is therefore the field
 * that must equal unit price x quantity; `amount_paid` includes tax, and is in
 * `fx_currency` when the buyer paid in a local currency, so it cannot be
 * compared for equality. Two more checks close the gaps `amount` leaves: a
 * discount code lowers what is paid without changing `amount`, and without a
 * currency conversion `amount_paid` can never be under the agreed total.
 */
export function paymentMismatch(
  order: Record<string, unknown> | null,
  expected: { expectedCents: number; currencies: string[] },
): PaymentMismatch | null {
  if (!order) return "order_missing";
  if (typeof order.currency !== "string" || expected.currencies.some((c) => c !== order.currency)) return "currency";
  if (!Number.isInteger(order.amount) || order.amount !== expected.expectedCents) return "amount";
  if (typeof order.discount_amount === "number" && order.discount_amount > 0) return "discount";
  const converted = typeof order.fx_currency === "string" && order.fx_currency !== order.currency;
  if (!converted && typeof order.amount_paid === "number" && order.amount_paid < expected.expectedCents) {
    return "amount_paid";
  }
  return null;
}

export interface CheckoutFeatureOptions {
  db?: Db;
  client?: CreemClient;
  env?: NodeJS.ProcessEnv;
  webhookSecret?: string;
  verify?: typeof verifyWebhookSignature;
}

/** Injectable service factory; production uses the test-mode Creem SDK client. */
export function createCheckoutFeature(options: CheckoutFeatureOptions = {}): CheckoutService {
  const db = options.db ?? getDb();
  const getClient = () => options.client ?? clientFromEnv(options.env);
  const getSecret = () => options.webhookSecret ?? process.env.CREEM_WEBHOOK_SECRET;
  const verify = options.verify ?? verifyWebhookSignature;
  const checkoutInFlight = new Map<string, Promise<{ checkoutId: string; checkoutUrl: string }>>();

  const createCheckoutForDeal: CheckoutService["createCheckoutForDeal"] = async (dealId) => {
    const row = readDeal(db, dealId);
    if (!row) throw new CheckoutError(404, "not_found", "The agreed deal was not found.");
    if (!validPrice(row, db)) throw new CheckoutError(409, "conflict", "The agreed price was refused.");
    if (row.creem_checkout_id && row.checkout_url) {
      if (!isCreemCheckoutUrl(row.checkout_url)) throw oneTimeClientError();
      return { checkoutId: row.creem_checkout_id, checkoutUrl: row.checkout_url };
    }
    if (row.status !== "pending") throw new CheckoutError(409, "conflict", "This deal is no longer available for checkout.");
    if (!row.creem_product_id) throw new CheckoutError(409, "conflict", "The product is not set up for checkout.");

    const existing = checkoutInFlight.get(dealId);
    if (existing) return existing;

    const pending = (async () => {
      try {
        const checkout = await getClient().checkouts.create({
          productId: row.creem_product_id!,
          units: row.quantity,
          customPrice: row.agreed_price_cents,
          requestId: dealId,
          successUrl: receiptUrl(row.id, (options.env ?? process.env).CHECKOUT_RETURN_ORIGIN),
          metadata: {
            dealId: row.id,
            negotiationId: row.negotiation_id,
            buyerRef: row.negotiation_id,
            productId: row.product_id,
          },
        });
        if (!checkout.id || !isCreemCheckoutUrl(checkout.checkoutUrl)) throw oneTimeClientError();

        const update = db
          .prepare(
            `UPDATE deals
                SET creem_checkout_id = ?, checkout_url = ?, creem_product_id = ?
              WHERE id = ? AND status = 'pending' AND creem_checkout_id IS NULL AND checkout_url IS NULL`,
          )
          .run(checkout.id, checkout.checkoutUrl, row.creem_product_id, row.id);
        if (update.changes === 1) return { checkoutId: checkout.id, checkoutUrl: checkout.checkoutUrl };

        const latest = readDeal(db, dealId);
        if (latest?.creem_checkout_id && isCreemCheckoutUrl(latest.checkout_url)) {
          return { checkoutId: latest.creem_checkout_id, checkoutUrl: latest.checkout_url };
        }
        throw oneTimeClientError();
      } catch (error) {
        if (error instanceof CheckoutError) throw error;
        // Avoid including provider payloads or credentials in logs or buyer responses.
        throw oneTimeClientError();
      }
    })();
    checkoutInFlight.set(dealId, pending);
    try {
      return await pending;
    } finally {
      if (checkoutInFlight.get(dealId) === pending) checkoutInFlight.delete(dealId);
    }
  };

  const handleCreemWebhook: CheckoutService["handleCreemWebhook"] = async (rawBody, signature) => {
    const secret = getSecret();
    if (!secret) throw new CheckoutError(503, "internal", "Creem webhook credentials are not configured.");
    if (!signature) throw new CheckoutError(401, "unauthorized", "Webhook signature is required.");

    try {
      await verify(rawBody, { "creem-signature": signature }, { secret });
    } catch {
      throw new CheckoutError(401, "unauthorized", "Webhook signature is invalid.");
    }

    let event: PaymentEvent;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!isRecord(parsed)) throw new Error("invalid payload");
      event = parsed as PaymentEvent;
    } catch {
      throw new CheckoutError(400, "bad_request", "Webhook payload is invalid.");
    }

    const eventId = typeof event.id === "string" ? event.id : "";
    const eventType = typeof event.eventType === "string" ? event.eventType : event.type;
    if (!eventId || typeof eventType !== "string") {
      throw new CheckoutError(400, "bad_request", "Webhook event is incomplete.");
    }
    if (eventType !== "checkout.completed") return { received: true };

    const checkoutObject = isRecord(event.object) ? event.object : isRecord(event.data) ? event.data : null;
    const checkoutId = checkoutObject && typeof checkoutObject.id === "string" ? checkoutObject.id : "";
    if (!checkoutId) throw new CheckoutError(400, "bad_request", "Completed checkout event is incomplete.");
    const now = Date.now();
    const timestamp = event.created_at;
    if (
      typeof timestamp !== "number" || !Number.isSafeInteger(timestamp) ||
      timestamp < now - EVENT_MAX_AGE_MS || timestamp > now + EVENT_FUTURE_SKEW_MS
    ) {
      throw new CheckoutError(400, "bad_request", "Checkout event timestamp is outside the allowed window.");
    }

    const order = checkoutObject && isRecord(checkoutObject.order) ? checkoutObject.order : null;

    db.transaction(() => {
      const deal = db
        .prepare(
          `SELECT d.id, d.negotiation_id, d.quantity, d.agreed_price_cents, d.currency,
                  d.status, n.product_id, p.currency AS product_currency,
                  COALESCE(d.creem_product_id, p.creem_product_id) AS creem_product_id
             FROM deals d
             JOIN negotiations n ON n.id = d.negotiation_id
             JOIN products p ON p.id = n.product_id
            WHERE d.creem_checkout_id = ?`,
        )
        .get(checkoutId) as
        | {
            id: string;
            negotiation_id: string;
            quantity: number;
            agreed_price_cents: number;
            currency: string;
            status: "pending" | "paid";
            product_id: string;
            creem_product_id: string | null;
            product_currency: string;
          }
        | undefined;
      // No deal carries this checkout id: nothing was handled, so the event id is
      // not recorded and a later redelivery of the same event is processed again.
      if (!deal) return;

      const mismatch = paymentMismatch(order, {
        expectedCents: deal.agreed_price_cents * deal.quantity,
        currencies: [deal.currency, deal.product_currency],
      }) ?? (productMatches(deal.creem_product_id, checkoutObject?.product, order?.product) ? null : "product");
      // webhook_events has no status column: a refused payment is recorded in
      // `type` so a replay is deduplicated and the refusal stays visible.
      const recordedType = mismatch ? `${eventType}:mismatch:${mismatch}` : eventType;
      const inserted = db
        .prepare("INSERT OR IGNORE INTO webhook_events (id, type, received_at) VALUES (?, ?, ?)")
        .run(eventId, recordedType, nowIso());
      if (inserted.changes === 0) return;
      if (deal.status !== "pending") return;

      if (mismatch) {
        // One line, no secret, no buyer data: ids and amounts only.
        console.warn(
          JSON.stringify({
            route: "creem.webhook",
            outcome: "payment_mismatch",
            reason: mismatch,
            eventId,
            dealId: deal.id,
            expectedCents: deal.agreed_price_cents * deal.quantity,
            expectedCurrency: deal.product_currency,
            orderAmount: order?.amount ?? null,
            orderAmountPaid: order?.amount_paid ?? null,
            orderCurrency: order?.currency ?? null,
          }),
        );
        return;
      }

      const paidAt = nowIso();
      const updated = db.prepare("UPDATE deals SET status = 'paid', paid_at = ? WHERE id = ? AND status = 'pending'").run(
        paidAt,
        deal.id,
      );
      if (updated.changes !== 1) return;

      db.prepare("UPDATE negotiations SET status = 'paid', updated_at = ? WHERE id = ?")
        .run(paidAt, deal.negotiation_id);
      db.prepare(
        `INSERT INTO messages (id, negotiation_id, role, kind, text, checkout_url, created_at)
         VALUES (?, ?, 'system', 'payment_confirmed', ?, NULL, ?)`,
      ).run(
        newId("msg"),
        deal.negotiation_id,
        paidMessage(db, {
          ...deal,
          creem_checkout_id: checkoutId,
          checkout_url: null,
        }),
        paidAt,
      );
    })();

    return { received: true };
  };

  return { createCheckoutForDeal, handleCreemWebhook };
}

let defaultCheckout: CheckoutService | undefined;
function getDefaultCheckout(): CheckoutService {
  defaultCheckout ??= createCheckoutFeature();
  return defaultCheckout;
}

export const createCheckoutForDeal: CheckoutService["createCheckoutForDeal"] = (dealId) =>
  getDefaultCheckout().createCheckoutForDeal(dealId);
export const handleCreemWebhook: CheckoutService["handleCreemWebhook"] = (rawBody, signature) =>
  getDefaultCheckout().handleCreemWebhook(rawBody, signature);
