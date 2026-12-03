/** Seeded payment simulation for rehearsals. No Creem checkout or charge is created. */
import "server-only";
import { createHmac } from "node:crypto";
import { CheckoutError } from "@/features/checkout";
import { getDb, newId, nowIso, type Db } from "@/lib/db";
import { getProduct } from "@/lib/db/products";

const DEMO_PRODUCT_ID = "prod_demo_down_parka";
const DEMO_QUANTITY = 2;
const DEMO_UNIT_PRICE_CENTS = 9_800;
const SIMULATED_CREEM_PRODUCT_ID = "prod_sim_demo_down_parka";

function simulationCheckoutId(dealId: string): string {
  return `ch_sim_${dealId}`;
}

/** Creates a fresh simulated receipt that can be replayed independently. */
export function seedSimulatedDeal(db?: Db): string {
  if (process.env.DEMO_MODE !== "1") throw new Error("Set DEMO_MODE=1 to seed a simulated deal.");

  const database = db ?? getDb();
  const product = getProduct(DEMO_PRODUCT_ID, database);
  if (!product) throw new Error("Run npm run db:seed before seeding a simulated deal.");

  const dealId = newId("deal_sim");
  const negotiationId = newId("neg_sim");
  const now = nowIso();
  database.transaction(() => {
    database.prepare(
      `INSERT INTO negotiations
         (id, product_id, buyer_kind, channel, buyer_label, status, created_at, updated_at)
       VALUES (?, ?, 'agent', 'mcp', 'Simulated payment', 'agreed', ?, ?)`,
    ).run(negotiationId, product.id, now, now);
    database.prepare(
      `INSERT INTO deals
         (id, negotiation_id, quantity, agreed_price_cents, currency, creem_checkout_id, creem_product_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      dealId, negotiationId, DEMO_QUANTITY, DEMO_UNIT_PRICE_CENTS,
      product.currency, simulationCheckoutId(dealId), SIMULATED_CREEM_PRODUCT_ID, now,
    );
  })();
  return dealId;
}

/** Signs a simulated completion for a reserved fixture, for the real webhook handler. */
export function createSimulationRequest(dealId: string, db?: Db): Request | null {
  if (process.env.DEMO_MODE !== "1" || !dealId.startsWith("deal_sim_")) return null;

  const checkoutId = simulationCheckoutId(dealId);
  const deal = (db ?? getDb()).prepare(
    `SELECT agreed_price_cents * quantity AS amount, currency, creem_product_id
       FROM deals WHERE id = ? AND creem_checkout_id = ?`,
  ).get(dealId, checkoutId) as { amount: number; currency: string; creem_product_id: string | null } | undefined;
  if (!deal || deal.creem_product_id !== SIMULATED_CREEM_PRODUCT_ID) return null;

  const secret = process.env.CREEM_WEBHOOK_SECRET;
  if (!secret) throw new CheckoutError(503, "internal", "Creem webhook credentials are not configured.");

  const body = JSON.stringify({
    id: `evt_sim_${dealId}`,
    eventType: "checkout.completed",
    created_at: Date.now(),
    object: {
      id: checkoutId,
      object: "checkout",
      status: "completed",
      order: {
        product: deal.creem_product_id, amount: deal.amount, amount_paid: deal.amount,
        currency: deal.currency, status: "paid",
      },
    },
  });
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  // This request is passed to the handler in process. There is no network call.
  return new Request("http://localhost/api/creem/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "creem-signature": signature },
    body,
  });
}
