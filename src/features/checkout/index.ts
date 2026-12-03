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
          metadata: {
            dealId: row.id,
            negotiationId: row.negotiation_id,
            buyerRef: row.negotiation_id,
            productId: row.product_id,
          },
        });
        if (
          !checkout.id ||
          typeof checkout.checkoutUrl !== "string" ||
          !/^https:\/\/\S+$/.test(checkout.checkoutUrl)
        ) {
          throw oneTimeClientError();
        }

        const update = db
          .prepare(
            `UPDATE deals
                SET creem_checkout_id = ?, checkout_url = ?
              WHERE id = ? AND status = 'pending' AND creem_checkout_id IS NULL AND checkout_url IS NULL`,
          )
          .run(checkout.id, checkout.checkoutUrl, row.id);
        if (update.changes === 1) return { checkoutId: checkout.id, checkoutUrl: checkout.checkoutUrl };

        const latest = readDeal(db, dealId);
        if (latest?.creem_checkout_id && latest.checkout_url) {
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

    db.transaction(() => {
      const inserted = db
        .prepare("INSERT OR IGNORE INTO webhook_events (id, type, received_at) VALUES (?, ?, ?)")
        .run(eventId, eventType, nowIso());
      if (inserted.changes === 0) return;

      const deal = db
        .prepare(
          `SELECT d.id, d.negotiation_id, d.quantity, d.agreed_price_cents, d.currency,
                  d.status, n.product_id, p.list_price_cents, p.name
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
            list_price_cents: number;
            name: string;
          }
        | undefined;
      if (!deal || deal.status !== "pending") return;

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
          creem_product_id: null,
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
