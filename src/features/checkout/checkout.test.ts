import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Creem } from "creem";
import { openDb, type Db } from "@/lib/db";
import { createCheckoutFeature } from "./index";

const WEBHOOK_SECRET = "test-webhook-secret";

function fixture() {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO stores (id, name, url, created_at) VALUES (?, ?, ?, ?)").run(
    "store_demo",
    "Aurora Outfitters",
    "https://shop.example",
    "2026-12-03T10:00:00.000Z",
  );
  db.prepare(
    `INSERT INTO products
       (id, store_id, name, description, list_price_cents, currency, creem_product_id, updated_at)
     VALUES (?, ?, ?, ?, ?, 'EUR', ?, ?)`,
  ).run("prod_demo_base_layer", "store_demo", "Merino base layer", "", 8900, "prod_creem_test", "2026-12-03T10:00:00.000Z");
  db.prepare(
    `INSERT INTO pricing_rules (product_id, production_cost_cents, shipping_cost_cents, min_margin_cents, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run("prod_demo_base_layer", 3200, 600, 1500, "2026-12-03T10:00:00.000Z");
  db.prepare(
    `INSERT INTO negotiations (id, product_id, buyer_kind, channel, status, created_at, updated_at)
     VALUES (?, ?, 'human', 'widget', 'agreed', ?, ?)`,
  ).run("neg_demo", "prod_demo_base_layer", "2026-12-03T10:00:00.000Z", "2026-12-03T10:00:00.000Z");
  db.prepare(
    `INSERT INTO deals (id, negotiation_id, quantity, agreed_price_cents, currency, concessions, status, created_at)
     VALUES (?, ?, ?, ?, 'EUR', '[]', 'pending', ?)`,
  ).run("deal_demo", "neg_demo", 2, 7476, "2026-12-03T10:00:00.000Z");

  const create = vi.fn(async () => ({ id: "ch_demo", checkoutUrl: "https://checkout.creem.io/ch_demo" }));
  const client = { checkouts: { create } } as unknown as Creem;
  const service = createCheckoutFeature({ db, client, webhookSecret: WEBHOOK_SECRET });
  return { db, create, service };
}

function signedEvent({
  product = "prod_creem_test", createdAt = Date.now(),
}: { product?: string | null; createdAt?: number } = {}) {
  const rawBody = JSON.stringify({
    id: "evt_demo",
    eventType: "checkout.completed",
    created_at: createdAt,
    object: {
      id: "ch_demo",
      object: "checkout",
      status: "completed",
      // 2 x 7476 before tax; amount_paid includes 24% VAT, as Creem sends it.
      order: { object: "order", product, amount: 14952, sub_total: 14952, tax_amount: 3588, amount_paid: 18540, currency: "EUR" },
    },
  });
  const signature = createHmac("sha256", WEBHOOK_SECRET).update(rawBody).digest("hex");
  return { rawBody, signature };
}

function scalar(db: Db, sql: string): number | string | null {
  return (db.prepare(sql).get() as Record<string, number | string | null>).value ?? null;
}

afterEach(() => vi.restoreAllMocks());

describe("Creem checkout", () => {
  it("accepts the sandbox checkout path returned by Creem", async () => {
    const { db, create, service } = fixture();
    try {
      const checkoutUrl = "https://creem.io/test/checkout/prod_creem_test/ch_demo";
      create.mockResolvedValueOnce({ id: "ch_demo", checkoutUrl });
      await expect(service.createCheckoutForDeal("deal_demo")).resolves.toEqual({ checkoutId: "ch_demo", checkoutUrl });
    } finally {
      db.close();
    }
  });

  it.each([
    "https://checkout.creem.io.evil.example/ch_demo",
    "https://creem.io@evil.example/test/checkout/ch_demo",
    "https://creem.io/dashboard",
  ])("rejects a checkout URL outside pinned Creem checkout paths (%s)", async (checkoutUrl) => {
    const { db, create, service } = fixture();
    try {
      create.mockResolvedValueOnce({ id: "ch_demo", checkoutUrl });
      await expect(service.createCheckoutForDeal("deal_demo")).rejects.toMatchObject({ status: 500 });
      expect(scalar(db, "SELECT checkout_url AS value FROM deals WHERE id = 'deal_demo'")).toBeNull();
      db.prepare("UPDATE deals SET creem_checkout_id = 'ch_demo', checkout_url = ? WHERE id = 'deal_demo'").run(checkoutUrl);
      await expect(service.createCheckoutForDeal("deal_demo")).rejects.toMatchObject({ status: 500 });
    } finally {
      db.close();
    }
  });

  it("creates a test checkout at the accepted per-unit custom price and is idempotent", async () => {
    const { db, create, service } = fixture();
    try {
      const first = await service.createCheckoutForDeal("deal_demo");
      const second = await service.createCheckoutForDeal("deal_demo");

      expect(first).toEqual({ checkoutId: "ch_demo", checkoutUrl: "https://checkout.creem.io/ch_demo" });
      expect(second).toEqual(first);
      expect(create).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: "prod_creem_test",
          units: 2,
          customPrice: 7476,
          requestId: "deal_demo",
          metadata: expect.objectContaining({ dealId: "deal_demo", buyerRef: "neg_demo" }),
        }),
      );
      expect(scalar(db, "SELECT creem_checkout_id AS value FROM deals WHERE id = 'deal_demo'")).toBe("ch_demo");
    } finally {
      db.close();
    }
  });

  it("refuses an agreed price that the shared guard no longer accepts", async () => {
    const { db, create, service } = fixture();
    try {
      db.prepare(
        "UPDATE pricing_rules SET min_margin_cents = 4200 WHERE product_id = 'prod_demo_base_layer'",
      ).run();
      await expect(service.createCheckoutForDeal("deal_demo")).rejects.toMatchObject({ status: 409, code: "conflict" });
      expect(create).not.toHaveBeenCalled();
    } finally {
      db.close();
    }
  });
});

describe("Creem checkout.completed webhook", () => {
  it.each(["prod_different", null])("refuses a completion with product %s even with the correct checkout and amount", async (product) => {
    const { db, service } = fixture();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await service.createCheckoutForDeal("deal_demo");
      const event = signedEvent({ product });
      await expect(service.handleCreemWebhook(event.rawBody, event.signature)).resolves.toEqual({ received: true });
      expect(scalar(db, "SELECT status AS value FROM deals WHERE id = 'deal_demo'")).toBe("pending");
      expect(scalar(db, "SELECT type AS value FROM webhook_events")).toBe("checkout.completed:mismatch:product");
    } finally {
      db.close();
    }
  });

  it.each([-25 * 60, 6])("rejects a signed checkout event whose timestamp is offset by %i minutes", async (offsetMinutes) => {
    const { db, service } = fixture();
    try {
      await service.createCheckoutForDeal("deal_demo");
      const event = signedEvent({ createdAt: Date.now() + offsetMinutes * 60 * 1000 });
      await expect(service.handleCreemWebhook(event.rawBody, event.signature)).rejects.toMatchObject({ status: 400 });
      expect(scalar(db, "SELECT status AS value FROM deals WHERE id = 'deal_demo'")).toBe("pending");
    } finally {
      db.close();
    }
  });

  it("rejects unsigned and invalid signatures before reading or applying the event", async () => {
    const { db, service } = fixture();
    try {
      await expect(service.handleCreemWebhook("not-json", null)).rejects.toMatchObject({ status: 401 });
      await expect(service.handleCreemWebhook("not-json", "invalid")).rejects.toMatchObject({ status: 401 });
      expect(scalar(db, "SELECT COUNT(*) AS value FROM webhook_events")).toBe(0);
    } finally {
      db.close();
    }
  });

  it("records the paid state and posts the savings summary once, including on event replay", async () => {
    const { db, service } = fixture();
    try {
      await service.createCheckoutForDeal("deal_demo");
      db.prepare("UPDATE products SET creem_product_id = 'prod_new' WHERE id = 'prod_demo_base_layer'").run();
      const event = signedEvent();
      await expect(service.handleCreemWebhook(event.rawBody, event.signature)).resolves.toEqual({ received: true });
      await expect(service.handleCreemWebhook(event.rawBody, event.signature)).resolves.toEqual({ received: true });

      expect(scalar(db, "SELECT status AS value FROM deals WHERE id = 'deal_demo'")).toBe("paid");
      expect(scalar(db, "SELECT status AS value FROM negotiations WHERE id = 'neg_demo'")).toBe("paid");
      expect(scalar(db, "SELECT COUNT(*) AS value FROM webhook_events")).toBe(1);
      expect(scalar(db, "SELECT COUNT(*) AS value FROM messages WHERE kind = 'payment_confirmed'")).toBe(1);
      expect(scalar(db, "SELECT text AS value FROM messages WHERE kind = 'payment_confirmed'")).toBe(
        "Paid — 2 items of Merino base layer. List €178.00, agreed €149.52; you saved €28.48 (16.0%).",
      );
    } finally {
      db.close();
    }
  });
});
