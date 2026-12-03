/** Send a locally signed checkout.completed event to the running app. */
import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { databasePath, openDb } from "@/lib/db";

process.loadEnvFile();
const dealId = process.argv[2];
const secret = process.env.CREEM_WEBHOOK_SECRET;
if (!dealId) throw new Error("Usage: npx tsx --conditions=react-server src/features/checkout/send-test-webhook.ts <deal-id>");
if (!secret) throw new Error("Set CREEM_WEBHOOK_SECRET in .env.");

const db = openDb(databasePath());
async function main() {
try {
  const deal = db
    .prepare(
      `SELECT d.creem_checkout_id, d.quantity, d.agreed_price_cents, d.currency,
              COALESCE(d.creem_product_id, p.creem_product_id) AS creem_product_id
         FROM deals d JOIN negotiations n ON n.id = d.negotiation_id
         JOIN products p ON p.id = n.product_id WHERE d.id = ?`,
    )
    .get(dealId) as
    | {
        creem_checkout_id: string | null; creem_product_id: string | null;
        quantity: number; agreed_price_cents: number; currency: string;
      }
    | undefined;
  if (!deal?.creem_checkout_id || !deal.creem_product_id) throw new Error("The deal does not have a Creem checkout yet.");

  const event = {
    id: `evt_demo_${randomUUID()}`,
    eventType: "checkout.completed",
    created_at: Date.now(),
    object: {
      id: deal.creem_checkout_id,
      object: "checkout",
      status: "completed",
      // The webhook refuses an event whose order does not match the deal.
      order: {
        object: "order",
        product: deal.creem_product_id,
        amount: deal.agreed_price_cents * deal.quantity,
        amount_paid: deal.agreed_price_cents * deal.quantity,
        currency: deal.currency,
        status: "paid",
        type: "onetime",
      },
    },
  };
  const rawBody = JSON.stringify(event);
  const signature = createHmac("sha256", secret!).update(rawBody).digest("hex");
  const target = process.env.WEBHOOK_URL || "http://localhost:3000/api/creem/webhook";
  const response = await fetch(target, {
    method: "POST",
    headers: { "content-type": "application/json", "creem-signature": signature },
    body: rawBody,
  });
  console.log(`Webhook response: ${response.status}`);
  if (!response.ok) process.exitCode = 1;
} finally {
  db.close();
}
}

main().catch(() => {
  console.error("Test webhook could not be sent.");
  process.exitCode = 1;
});
