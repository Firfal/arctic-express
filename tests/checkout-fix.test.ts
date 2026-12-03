/**
 * Tests for the fixes on top of PR #19 (issue #8): the paid amount and currency
 * check, unmatched events, the body size limit and the idempotent product seed.
 * Creem is faked at the HTTP boundary (the real SDK runs on a stubbed fetch).
 */
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Creem } from "creem";
import { openDb, type Db } from "@/lib/db";
import { seedDemoStore } from "@/lib/db/seed";
import { createCheckoutFeature } from "@/features/checkout";
import { creemExternalId, linkCreemProducts } from "@/features/checkout/creem-products";

const SECRET = "whtest_fix_secret_value";
const API_KEY = "creem_test_fix_key_value";
const BASE = "prod_demo_base_layer"; // list 8900, floor 5300

let db: Db;
let warn: ReturnType<typeof vi.spyOn>;
const sign = (raw: string) => createHmac("sha256", SECRET).update(raw).digest("hex");
const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
const status = (dealId: string) =>
  (db.prepare("SELECT status FROM deals WHERE id = ?").get(dealId) as { status: string }).status;

function makeDeal(id: string, unitPriceCents: number, quantity: number): string {
  db.prepare(
    `INSERT INTO negotiations (id, product_id, buyer_kind, channel, status, created_at, updated_at)
     VALUES (?, ?, 'agent', 'mcp', 'agreed', '2026-12-03T10:00:00.000Z', '2026-12-03T10:00:00.000Z')`,
  ).run(`neg_${id}`, BASE);
  db.prepare(
    `INSERT INTO deals (id, negotiation_id, quantity, agreed_price_cents, currency, concessions, status, created_at)
     VALUES (?, ?, ?, ?, 'EUR', '[]', 'pending', '2026-12-03T10:00:00.000Z')`,
  ).run(id, `neg_${id}`, quantity, unitPriceCents);
  return id;
}

/** A service whose Creem client hands out the given checkout id. */
function service(checkoutId = "ch_fix") {
  const client = {
    checkouts: { create: async () => ({ id: checkoutId, checkoutUrl: `https://checkout.creem.io/test/${checkoutId}` }) },
  } as unknown as Creem;
  return createCheckoutFeature({ db, client, webhookSecret: SECRET });
}

function completed(checkoutId: string, order: Record<string, unknown> | null, eventId = "evt_fix") {
  return JSON.stringify({
    id: eventId,
    eventType: "checkout.completed",
    created_at: Date.now(),
    object: {
      id: checkoutId, object: "checkout", status: "completed",
      ...(order ? { order: { product: `prod_creem_${BASE}`, ...order } } : {}),
    },
  });
}

beforeEach(() => {
  db = openDb(":memory:");
  seedDemoStore(db);
  db.prepare("UPDATE products SET creem_product_id = 'prod_creem_' || id").run();
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  db.close();
});

describe("webhook: the paid amount must match the deal", () => {
  // Deal: 2 x 8000 = 16000 cents, EUR.
  async function pendingDeal() {
    const dealId = makeDeal("deal_fix", 8000, 2);
    const svc = service();
    await svc.createCheckoutForDeal(dealId);
    return { dealId, svc };
  }

  it("accepts a payment with tax on top: amount is the pre-tax total, amount_paid includes VAT", async () => {
    const { dealId, svc } = await pendingDeal();
    const raw = completed("ch_fix", {
      amount: 16000,
      sub_total: 16000,
      tax_amount: 3840,
      amount_due: 19840,
      amount_paid: 19840,
      currency: "EUR",
    });
    await expect(svc.handleCreemWebhook(raw, sign(raw))).resolves.toEqual({ received: true });
    expect(status(dealId)).toBe("paid");
    expect(warn).not.toHaveBeenCalled();
  });

  it("accepts a payment charged in the buyer's local currency when the product amount matches", async () => {
    const { dealId, svc } = await pendingDeal();
    const raw = completed("ch_fix", {
      amount: 16000,
      currency: "EUR",
      fx_currency: "SEK",
      fx_amount: 180000,
      amount_paid: 9000, // in fx_currency: not comparable with the EUR total
    });
    await svc.handleCreemWebhook(raw, sign(raw));
    expect(status(dealId)).toBe("paid");
  });

  it.each([
    ["the per-unit price instead of the total", { amount: 8000, amount_paid: 8000, currency: "EUR" }, "amount"],
    ["a higher amount", { amount: 16001, amount_paid: 16001, currency: "EUR" }, "amount"],
    ["a non-integer amount", { amount: "16000", currency: "EUR" }, "amount"],
    ["another currency", { amount: 16000, amount_paid: 16000, currency: "USD" }, "currency"],
    ["a discount code", { amount: 16000, discount_amount: 4000, amount_paid: 12000, currency: "EUR" }, "discount"],
    ["less paid than the total", { amount: 16000, amount_paid: 100, currency: "EUR" }, "amount_paid"],
    ["no order at all", null, "order_missing"],
  ])("refuses %s: answers 200, stays pending, recorded once, no message", async (_name, order, reason) => {
    const { dealId, svc } = await pendingDeal();
    const raw = completed("ch_fix", order);
    // Resolves (the route answers 200), three times: a replay must not loop or log again.
    for (let i = 0; i < 3; i++) await expect(svc.handleCreemWebhook(raw, sign(raw))).resolves.toEqual({ received: true });

    expect(status(dealId)).toBe("pending");
    expect(count("SELECT COUNT(*) AS n FROM messages WHERE kind = 'payment_confirmed'")).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM negotiations WHERE status = 'paid'")).toBe(0);
    expect(db.prepare("SELECT id, type FROM webhook_events").all()).toEqual([
      { id: "evt_fix", type: `checkout.completed:mismatch:${reason}` },
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0]![0]);
    expect(JSON.parse(line)).toMatchObject({ outcome: "payment_mismatch", reason, dealId, expectedCents: 16000 });
    expect(line).not.toContain(SECRET);
  });

  it("a refused event does not block the real payment that follows under a new event id", async () => {
    const { dealId, svc } = await pendingDeal();
    const bad = completed("ch_fix", { amount: 6000, amount_paid: 6000, currency: "EUR" }, "evt_bad");
    const good = completed("ch_fix", { amount: 16000, amount_paid: 16000, currency: "EUR" }, "evt_good");
    await svc.handleCreemWebhook(bad, sign(bad));
    await svc.handleCreemWebhook(good, sign(good));
    expect(status(dealId)).toBe("paid");
    expect(count("SELECT COUNT(*) AS n FROM messages WHERE kind = 'payment_confirmed'")).toBe(1);
  });
});

describe("webhook: an event for a checkout that is on no deal yet (defect 3)", () => {
  it("is acknowledged without being recorded, so its redelivery is applied once the deal has the checkout", async () => {
    const dealId = makeDeal("deal_late", 8000, 1);
    const svc = service("ch_late");
    const raw = completed("ch_late", { amount: 8000, amount_paid: 8000, currency: "EUR" }, "evt_late");

    await expect(svc.handleCreemWebhook(raw, sign(raw))).resolves.toEqual({ received: true });
    expect(count("SELECT COUNT(*) AS n FROM webhook_events")).toBe(0);
    expect(status(dealId)).toBe("pending");

    await svc.createCheckoutForDeal(dealId);
    // Same event id, redelivered.
    await svc.handleCreemWebhook(raw, sign(raw));
    await svc.handleCreemWebhook(raw, sign(raw));
    expect(status(dealId)).toBe("paid");
    expect(count("SELECT COUNT(*) AS n FROM webhook_events")).toBe(1);
    expect(count("SELECT COUNT(*) AS n FROM messages WHERE kind = 'payment_confirmed'")).toBe(1);
  });
});

describe("webhook route: body size limit (defect 4)", () => {
  const saved = process.env.CREEM_WEBHOOK_SECRET;
  beforeEach(() => {
    process.env.CREEM_WEBHOOK_SECRET = SECRET;
  });
  afterEach(() => {
    if (saved !== undefined) process.env.CREEM_WEBHOOK_SECRET = saved;
    else delete process.env.CREEM_WEBHOOK_SECRET;
  });
  const post = async (init: RequestInit) => {
    const { POST } = await import("@/app/api/creem/webhook/route");
    return POST(new Request("http://localhost/api/creem/webhook", { method: "POST", ...init }));
  };

  it("refuses a declared length over 1 MB with 413 without reading the body", async () => {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    const res = await post({
      body,
      headers: { "content-length": String(5 * 1024 * 1024), "creem-signature": "ab".repeat(32) },
      duplex: "half",
    } as RequestInit);
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "bad_request" } });
    expect(pulled).toBeLessThanOrEqual(1); // the stream's own first buffer fill at most
  });

  it("stops reading a body with no declared length once it passes 1 MB", async () => {
    let sent = 0;
    const chunk = new Uint8Array(64 * 1024).fill(120);
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    const res = await post({ body, headers: { "creem-signature": "ab".repeat(32) }, duplex: "half" } as RequestInit);
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(2 * 1024 * 1024); // an endless stream, cut just past the limit
  });

  it("still accepts a signed body just under the limit", async () => {
    const raw = JSON.stringify({ id: "evt_pad", eventType: "refund.created", pad: "é".repeat(400_000) });
    expect(Buffer.byteLength(raw)).toBeGreaterThan(800_000);
    const res = await post({ body: raw, headers: { "creem-signature": sign(raw) } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true });
  });
});

describe("Creem product seed is idempotent (defect 5)", () => {
  let remote: Record<string, unknown>[];
  let calls: { method: string; path: string; externalId: string | null; key: string | null }[];

  function creemProduct(externalId: string, n: number) {
    return {
      id: `prod_remote_${n}`,
      mode: "test",
      object: "product",
      name: "x",
      description: "x",
      price: 8900,
      currency: "EUR",
      billing_type: "onetime",
      billing_period: "once",
      status: "active",
      tax_mode: "exclusive",
      tax_category: "saas",
      external_id: externalId,
      metadata: null,
      created_at: "2026-12-03T10:00:00.000Z",
      updated_at: "2026-12-03T10:00:00.000Z",
    };
  }

  beforeEach(() => {
    remote = [];
    calls = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      const key = req.headers.get("x-api-key");
      if (req.method === "GET" && url.pathname === "/v1/products/search") {
        const externalId = url.searchParams.get("external_id");
        calls.push({ method: "GET", path: url.pathname, externalId, key });
        const items = remote.filter((p) => p.external_id === externalId);
        return Response.json({
          items,
          pagination: { total_records: items.length, total_pages: 1, current_page: 1, next_page: null, prev_page: null },
        });
      }
      if (req.method === "POST" && url.pathname === "/v1/products") {
        const body = (await req.json()) as { external_id: string };
        calls.push({ method: "POST", path: url.pathname, externalId: body.external_id, key });
        const product = creemProduct(body.external_id, remote.length + 1);
        remote.push(product);
        return Response.json({ ...product, write_result: { result: "created", dry_run: false, changes: [], warnings: [] } });
      }
      return new Response("unexpected call", { status: 500 });
    });
  });

  const creem = () => new Creem({ apiKey: API_KEY, server: "test" });
  const links = () =>
    db.prepare("SELECT id, creem_product_id FROM products ORDER BY id").all() as { id: string; creem_product_id: string }[];
  const creates = () => calls.filter((c) => c.method === "POST");

  it("creates each product once on the test API, then a reset and a re-run reuse them: no duplicate", async () => {
    db.prepare("UPDATE products SET creem_product_id = NULL").run();

    const first = await linkCreemProducts(db, creem());
    expect(first.map((p) => p.outcome)).toEqual(["created", "created", "created"]);
    expect(creates()).toHaveLength(3);
    expect(new Set(calls.map((c) => c.key))).toEqual(new Set([API_KEY]));
    const linkedFirst = links();
    expect(creates().map((c) => c.externalId).sort()).toEqual(linkedFirst.map((p) => creemExternalId(p.id)).sort());

    // What `npm run db:reset` does to the link.
    db.prepare("UPDATE products SET creem_product_id = NULL").run();
    const second = await linkCreemProducts(db, creem());
    expect(second.map((p) => p.outcome)).toEqual(["reused", "reused", "reused"]);
    expect(creates()).toHaveLength(3); // unchanged
    expect(remote).toHaveLength(3);
    expect(links()).toEqual(linkedFirst);
  });

  it("does not call Creem at all for products that are already linked", async () => {
    const result = await linkCreemProducts(db, creem());
    expect(result.every((p) => p.outcome === "already_linked")).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("ignores a search result whose external_id is not the one asked for", async () => {
    db.prepare("UPDATE products SET creem_product_id = NULL WHERE id = ?").run(BASE);
    remote.push(creemProduct("someone-else", 99));
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.method === "GET") {
        // A store that ignores the filter and returns everything.
        return Response.json({
          items: remote,
          pagination: { total_records: remote.length, total_pages: 1, current_page: 1, next_page: null, prev_page: null },
        });
      }
      return original(req);
    });
    const [linked] = (await linkCreemProducts(db, creem())).filter((p) => p.productId === BASE);
    expect(linked).toMatchObject({ outcome: "created" });
    expect(linked!.creemProductId).not.toBe("prod_remote_99");
  });
});
