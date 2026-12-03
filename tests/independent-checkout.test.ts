/**
 * Independent tests for the Creem checkout and webhook (issue #8, PR #19).
 *
 * Creem is faked at the HTTP boundary: the real `creem` SDK runs, `fetch` is
 * stubbed, so the request body the SDK sends (product_id, units, custom_price,
 * x-api-key) is what is checked. Webhook signatures are computed for real:
 * HMAC-SHA256 hex of the raw body, header `creem-signature`.
 *
 * A test that exposes a defect stays failing on purpose.
 */
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb, type Db } from "@/lib/db";
import { seedDemoStore } from "@/lib/db/seed";
import { createCheckoutFeature } from "@/features/checkout";
import { createNegotiationEngine, type EngineOptions } from "@/features/negotiation/engine";
import type { ModelClient, ModelReply } from "@/features/negotiation/model";
import { NotImplementedError } from "@/lib/http";

const SECRET = "whtest_independent_secret_value";
const API_KEY = "creem_test_independent_key_value";
const BASE = "prod_demo_base_layer"; // list 8900, floor 5300 (3200 + 600 + 1500)
const CREEM_PRODUCT = "prod_creem_base_layer";

let db: Db;
let creemCalls: { url: string; headers: Headers; body: Record<string, unknown> }[];
let checkoutSeq: number;

function stubCreem(response?: (body: Record<string, unknown>) => Response | Promise<Response>) {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const body = JSON.parse(await req.text()) as Record<string, unknown>;
    creemCalls.push({ url: req.url, headers: req.headers, body });
    if (response) return response(body);
    const id = `ch_${++checkoutSeq}`;
    return Response.json({
      id,
      mode: "test",
      object: "checkout",
      status: "pending",
      product: body.product_id,
      units: body.units,
      custom_price: body.custom_price,
      checkout_url: `https://checkout.creem.io/test/${id}`,
    });
  });
}

function service(extra: Parameters<typeof createCheckoutFeature>[0] = {}) {
  return createCheckoutFeature({
    db,
    env: { CREEM_TEST_API_KEY: API_KEY } as unknown as NodeJS.ProcessEnv,
    webhookSecret: SECRET,
    ...extra,
  });
}

let negSeq = 0;
function makeDeal(unitPriceCents: number, quantity = 1, productId = BASE): string {
  const neg = `neg_t${++negSeq}`;
  const deal = `deal_t${negSeq}`;
  db.prepare(
    `INSERT INTO negotiations (id, product_id, buyer_kind, channel, status, created_at, updated_at)
     VALUES (?, ?, 'agent', 'mcp', 'agreed', '2026-12-03T10:00:00.000Z', '2026-12-03T10:00:00.000Z')`,
  ).run(neg, productId);
  db.prepare(
    `INSERT INTO deals (id, negotiation_id, quantity, agreed_price_cents, currency, concessions, status, created_at)
     VALUES (?, ?, ?, ?, 'EUR', '[]', 'pending', '2026-12-03T10:00:00.000Z')`,
  ).run(deal, neg, quantity, unitPriceCents);
  return deal;
}

const dealRow = (id: string) =>
  db.prepare("SELECT * FROM deals WHERE id = ?").get(id) as {
    status: string;
    paid_at: string | null;
    creem_checkout_id: string | null;
    checkout_url: string | null;
    negotiation_id: string;
  };
const count = (sql: string, ...args: unknown[]) => (db.prepare(sql).get(...args) as { n: number }).n;
const sign = (raw: string, secret = SECRET) => createHmac("sha256", secret).update(raw).digest("hex");

function completed(checkoutId: string, opts: { eventId?: string; amount?: number; currency?: string } = {}) {
  return JSON.stringify({
    id: opts.eventId ?? `evt_${checkoutId}`,
    eventType: "checkout.completed",
    created_at: 1764756000000,
    object: {
      id: checkoutId,
      object: "checkout",
      status: "completed",
      mode: "test",
      order: {
        id: "ord_1",
        object: "order",
        mode: "test",
        product: CREEM_PRODUCT,
        amount: opts.amount,
        amount_paid: opts.amount,
        currency: opts.currency ?? "EUR",
        status: "paid",
        type: "onetime",
      },
    },
  });
}

async function paidCheckout(unit: number, quantity = 1) {
  const dealId = makeDeal(unit, quantity);
  const { checkoutId } = await service().createCheckoutForDeal(dealId);
  return { dealId, checkoutId, total: unit * quantity };
}

beforeEach(() => {
  db = openDb(":memory:");
  seedDemoStore(db);
  db.prepare("UPDATE products SET creem_product_id = ? WHERE id = ?").run(CREEM_PRODUCT, BASE);
  db.prepare("UPDATE products SET creem_product_id = 'prod_creem_' || id WHERE creem_product_id IS NULL").run();
  creemCalls = [];
  checkoutSeq = 0;
  stubCreem();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("checkout: the money rule", () => {
  it("sends the deal's per-unit price, quantity and product to the Creem test API with the key in a header", async () => {
    const dealId = makeDeal(7400, 3);
    const result = await service().createCheckoutForDeal(dealId);

    expect(creemCalls).toHaveLength(1);
    const call = creemCalls[0]!;
    expect(call.url).toMatch(/^https:\/\/test-api\.creem\.io\/v1\/checkouts$/);
    expect(call.headers.get("x-api-key")).toBe(API_KEY);
    // Creem: custom_price is per unit, total = custom_price × units = 22200 cents.
    expect(call.body).toMatchObject({ product_id: CREEM_PRODUCT, units: 3, custom_price: 7400 });
    expect((call.body.custom_price as number) * (call.body.units as number)).toBe(7400 * 3);
    expect(result.checkoutUrl).toMatch(/^https:\/\//);
    expect(dealRow(dealId)).toMatchObject({ creem_checkout_id: result.checkoutId, checkout_url: result.checkoutUrl });
  });

  it("the checkout service takes only a deal id: no amount, no URL from the caller", () => {
    expect(service().createCheckoutForDeal.length).toBe(1);
  });

  it("the database refuses to change the price or quantity of a deal after creation", () => {
    const dealId = makeDeal(7400, 1);
    expect(() => db.prepare("UPDATE deals SET agreed_price_cents = 100 WHERE id = ?").run(dealId)).toThrow(/final/);
    expect(() => db.prepare("UPDATE deals SET quantity = 50 WHERE id = ?").run(dealId)).toThrow(/final/);
    expect(() => db.prepare("DELETE FROM deals WHERE id = ?").run(dealId)).toThrow(/final/);
  });

  it("a deal under Creem's 100-cent minimum or under the floor cannot exist", () => {
    expect(() => makeDeal(99)).toThrow();
    expect(() => makeDeal(5299)).toThrow(/price refused/);
  });

  it("a second call returns the same checkout and makes no second Creem call", async () => {
    const dealId = makeDeal(8000);
    const svc = service();
    const a = await svc.createCheckoutForDeal(dealId);
    const b = await svc.createCheckoutForDeal(dealId);
    const c = await service().createCheckoutForDeal(dealId); // fresh instance, same database
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect(creemCalls).toHaveLength(1);
  });

  it("ten concurrent calls on one instance make one Creem call and return one URL", async () => {
    const dealId = makeDeal(8000);
    const svc = service();
    const results = await Promise.all(Array.from({ length: 10 }, () => svc.createCheckoutForDeal(dealId)));
    expect(new Set(results.map((r) => r.checkoutUrl)).size).toBe(1);
    expect(creemCalls).toHaveLength(1);
    expect(dealRow(dealId).checkout_url).toBe(results[0]!.checkoutUrl);
  });

  it("concurrent calls from two instances (two server processes) still return one URL, the one stored", async () => {
    const dealId = makeDeal(8000);
    const [a, b] = await Promise.all([service().createCheckoutForDeal(dealId), service().createCheckoutForDeal(dealId)]);
    expect(a).toEqual(b);
    expect(dealRow(dealId).checkout_url).toBe(a.checkoutUrl);
    // Informational: each process calls Creem once; the loser's Creem session is never shown.
    expect(creemCalls.length).toBeLessThanOrEqual(2);
    for (const c of creemCalls) expect(c.body.request_id).toBe(dealId);
  });

  it("an unknown deal is a 404 and calls nobody", async () => {
    await expect(service().createCheckoutForDeal("deal_nope")).rejects.toMatchObject({ status: 404 });
    expect(creemCalls).toHaveLength(0);
  });

  it("a paid deal without a checkout gets none", async () => {
    const dealId = makeDeal(8000);
    db.prepare("UPDATE deals SET status = 'paid' WHERE id = ?").run(dealId);
    await expect(service().createCheckoutForDeal(dealId)).rejects.toMatchObject({ status: 409 });
    expect(creemCalls).toHaveLength(0);
  });

  it("a paid deal with a checkout returns the same checkout, never a new one", async () => {
    const { dealId, checkoutId } = await paidCheckout(8000);
    db.prepare("UPDATE deals SET status = 'paid' WHERE id = ?").run(dealId);
    const again = await service().createCheckoutForDeal(dealId);
    expect(again.checkoutId).toBe(checkoutId);
    expect(creemCalls).toHaveLength(1);
  });

  it("a product with no Creem product id is refused without a call", async () => {
    db.prepare("UPDATE products SET creem_product_id = NULL WHERE id = ?").run(BASE);
    await expect(service().createCheckoutForDeal(makeDeal(8000))).rejects.toMatchObject({ status: 409 });
    expect(creemCalls).toHaveLength(0);
  });

  it("a Creem answer without an https URL is not stored", async () => {
    stubCreem(() =>
      Response.json({ id: "ch_x", mode: "test", object: "checkout", status: "pending", product: CREEM_PRODUCT, checkout_url: "http://evil.example/pay" }),
    );
    const dealId = makeDeal(8000);
    await expect(service().createCheckoutForDeal(dealId)).rejects.toMatchObject({ status: 500 });
    expect(dealRow(dealId).checkout_url).toBeNull();
  });

  it("a Creem error does not leak the API key or Creem's payload", async () => {
    stubCreem(() => Response.json({ message: `bad key ${API_KEY}`, trace_id: "t" }, { status: 400 }));
    const err = (await service().createCheckoutForDeal(makeDeal(8000)).catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(Error);
    expect(JSON.stringify({ m: err.message, s: err.stack })).not.toContain(API_KEY);
    expect(err.message).not.toMatch(/bad key/);
  });

  it("without a Creem key it fails before any network call, and never names a value", async () => {
    const svc = createCheckoutFeature({ db, env: {} as unknown as NodeJS.ProcessEnv, webhookSecret: SECRET });
    await expect(svc.createCheckoutForDeal(makeDeal(8000))).rejects.toMatchObject({ status: 503 });
    expect(creemCalls).toHaveLength(0);
  });
});

describe("webhook: signature", () => {
  it("missing signature: 401, nothing changes", async () => {
    const { dealId, checkoutId } = await paidCheckout(8000);
    await expect(service().handleCreemWebhook(completed(checkoutId), null)).rejects.toMatchObject({ status: 401 });
    expect(dealRow(dealId).status).toBe("pending");
  });

  it("wrong signature, and a signature made with another secret: 401", async () => {
    const { dealId, checkoutId } = await paidCheckout(8000);
    const raw = completed(checkoutId);
    await expect(service().handleCreemWebhook(raw, "00".repeat(32))).rejects.toMatchObject({ status: 401 });
    await expect(service().handleCreemWebhook(raw, sign(raw, "other"))).rejects.toMatchObject({ status: 401 });
    expect(dealRow(dealId).status).toBe("pending");
  });

  it("a right signature on a modified body: 401", async () => {
    const { dealId, checkoutId } = await paidCheckout(8000);
    const raw = completed(checkoutId);
    const sig = sign(raw);
    const tampered = raw.replace('"status":"completed"', '"status":"completed" ');
    await expect(service().handleCreemWebhook(tampered, sig)).rejects.toMatchObject({ status: 401 });
    // Re-serialised JSON (same content, other bytes) must also fail: the check is on the raw body.
    await expect(service().handleCreemWebhook(JSON.stringify(JSON.parse(raw), null, 1), sig)).rejects.toMatchObject({
      status: 401,
    });
    expect(dealRow(dealId).status).toBe("pending");
  });

  it("the signature is checked before parsing: invalid JSON with a bad signature is a 401, not a 400", async () => {
    await expect(service().handleCreemWebhook("{not json", "ab".repeat(32))).rejects.toMatchObject({ status: 401 });
    await expect(service().handleCreemWebhook("{not json", sign("{not json"))).rejects.toMatchObject({ status: 400 });
  });

  it("no webhook secret configured: fails closed, even with a signature computed with an empty key", async () => {
    const saved = process.env.CREEM_WEBHOOK_SECRET;
    delete process.env.CREEM_WEBHOOK_SECRET;
    try {
      const { dealId, checkoutId } = await paidCheckout(8000);
      const svc = createCheckoutFeature({ db, env: { CREEM_TEST_API_KEY: API_KEY } as unknown as NodeJS.ProcessEnv });
      const raw = completed(checkoutId);
      await expect(svc.handleCreemWebhook(raw, sign(raw, ""))).rejects.toMatchObject({ status: 503 });
      const empty = createCheckoutFeature({ db, webhookSecret: "" });
      await expect(empty.handleCreemWebhook(raw, sign(raw, ""))).rejects.toMatchObject({ status: 503 });
      expect(dealRow(dealId).status).toBe("pending");
    } finally {
      if (saved !== undefined) process.env.CREEM_WEBHOOK_SECRET = saved;
    }
  });
});

describe("webhook: applying a payment", () => {
  it("a valid checkout.completed marks the deal and negotiation paid with one payment_confirmed message", async () => {
    const { dealId, checkoutId, total } = await paidCheckout(8000, 2);
    const raw = completed(checkoutId, { amount: total });
    await expect(service().handleCreemWebhook(raw, sign(raw))).resolves.toEqual({ received: true });
    const deal = dealRow(dealId);
    expect(deal.status).toBe("paid");
    expect(deal.paid_at).toBeTruthy();
    expect(count("SELECT COUNT(*) AS n FROM negotiations WHERE id = ? AND status = 'paid'", deal.negotiation_id)).toBe(1);
    const msgs = db
      .prepare("SELECT role, kind, text, checkout_url FROM messages WHERE negotiation_id = ? AND kind = 'payment_confirmed'")
      .all(deal.negotiation_id) as { role: string; text: string; checkout_url: string | null }[];
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ role: "system", checkout_url: null });
    // No cost, margin or floor numbers in the buyer-visible text.
    for (const n of ["53.00", "32.00", "6.00", "15.00"]) expect(msgs[0]!.text).not.toContain(n);
  });

  it("the same delivery replayed twice and ten times: paid once, one message", async () => {
    const { dealId, checkoutId, total } = await paidCheckout(8000);
    const raw = completed(checkoutId, { amount: total });
    const svc = service();
    for (let i = 0; i < 10; i++) await expect(svc.handleCreemWebhook(raw, sign(raw))).resolves.toEqual({ received: true });
    await Promise.all(Array.from({ length: 5 }, () => service().handleCreemWebhook(raw, sign(raw))));
    const neg = dealRow(dealId).negotiation_id;
    expect(count("SELECT COUNT(*) AS n FROM messages WHERE negotiation_id = ? AND kind = 'payment_confirmed'", neg)).toBe(1);
    expect(count("SELECT COUNT(*) AS n FROM webhook_events")).toBe(1);
  });

  it("two different deliveries (new event ids) for the same checkout: still paid once, one message", async () => {
    const { dealId, checkoutId, total } = await paidCheckout(8000);
    for (const eventId of ["evt_a", "evt_b", "evt_c"]) {
      const raw = completed(checkoutId, { eventId, amount: total });
      await service().handleCreemWebhook(raw, sign(raw));
    }
    const neg = dealRow(dealId).negotiation_id;
    expect(count("SELECT COUNT(*) AS n FROM messages WHERE negotiation_id = ? AND kind = 'payment_confirmed'", neg)).toBe(1);
  });

  it("unknown event types are acknowledged and change nothing", async () => {
    const { dealId, checkoutId } = await paidCheckout(8000);
    for (const type of ["refund.created", "subscription.paid", "checkout.whatever"]) {
      const raw = JSON.stringify({ id: `evt_${type}`, eventType: type, object: { id: checkoutId } });
      await expect(service().handleCreemWebhook(raw, sign(raw))).resolves.toEqual({ received: true });
    }
    expect(dealRow(dealId).status).toBe("pending");
  });

  it("checkout.completed for an unknown checkout is acknowledged and changes nothing", async () => {
    const { dealId } = await paidCheckout(8000);
    const raw = completed("ch_unknown", { amount: 8000 });
    await expect(service().handleCreemWebhook(raw, sign(raw))).resolves.toEqual({ received: true });
    expect(dealRow(dealId).status).toBe("pending");
    expect(count("SELECT COUNT(*) AS n FROM messages WHERE kind = 'payment_confirmed'")).toBe(0);
  });

  it("out of order: an unrelated event first, then the completion, then an older replay: paid once", async () => {
    const { dealId, checkoutId, total } = await paidCheckout(8000);
    const refund = JSON.stringify({ id: "evt_r", eventType: "refund.created", object: { id: "ref_1", checkout: checkoutId } });
    const done = completed(checkoutId, { eventId: "evt_done", amount: total });
    const early = completed(checkoutId, { eventId: "evt_early", amount: total });
    for (const raw of [refund, done, early, done]) await service().handleCreemWebhook(raw, sign(raw));
    const neg = dealRow(dealId).negotiation_id;
    expect(dealRow(dealId).status).toBe("paid");
    expect(count("SELECT COUNT(*) AS n FROM messages WHERE negotiation_id = ? AND kind = 'payment_confirmed'", neg)).toBe(1);
  });

  it("DEFECT CHECK: a paid amount lower than the agreed total does not mark the deal paid", async () => {
    const { dealId, checkoutId, total } = await paidCheckout(8000, 2);
    const raw = completed(checkoutId, { amount: total - 10000 });
    await service().handleCreemWebhook(raw, sign(raw)).catch(() => undefined);
    expect(dealRow(dealId).status).toBe("pending");
  });

  it("DEFECT CHECK: a payment in another currency does not mark the deal paid", async () => {
    const { dealId, checkoutId, total } = await paidCheckout(8000);
    const raw = completed(checkoutId, { amount: total, currency: "JPY" });
    await service().handleCreemWebhook(raw, sign(raw)).catch(() => undefined);
    expect(dealRow(dealId).status).toBe("pending");
  });

  it("an empty body is refused (signed: 400, unsigned: 401)", async () => {
    await expect(service().handleCreemWebhook("", null)).rejects.toMatchObject({ status: 401 });
    await expect(service().handleCreemWebhook("", sign(""))).rejects.toMatchObject({ status: 400 });
  });

  it("a 5 MB body with a bad signature is refused with 401 and does not crash", async () => {
    const huge = JSON.stringify({ id: "evt_big", eventType: "checkout.completed", pad: "x".repeat(5_000_000) });
    await expect(service().handleCreemWebhook(huge, "ab".repeat(32))).rejects.toMatchObject({ status: 401 });
  });

  it("errors never contain the webhook secret", async () => {
    const raw = completed("ch_x");
    const errs = await Promise.all([
      service().handleCreemWebhook(raw, null).catch((e: unknown) => e),
      service().handleCreemWebhook(raw, "zz").catch((e: unknown) => e),
      service().handleCreemWebhook("[]", sign("[]")).catch((e: unknown) => e),
    ]);
    for (const e of errs) expect(JSON.stringify({ m: (e as Error).message, s: (e as Error).stack })).not.toContain(SECRET);
  });
});

describe("webhook route POST /api/creem/webhook", () => {
  const saved = process.env.CREEM_WEBHOOK_SECRET;
  afterEach(() => {
    if (saved !== undefined) process.env.CREEM_WEBHOOK_SECRET = saved;
    else delete process.env.CREEM_WEBHOOK_SECRET;
  });
  const post = async (body: string, headers: Record<string, string> = {}) => {
    const { POST } = await import("@/app/api/creem/webhook/route");
    return POST(new Request("http://localhost/api/creem/webhook", { method: "POST", body, headers }));
  };

  it("no secret in the environment: 503, no CORS header, secret-free body", async () => {
    delete process.env.CREEM_WEBHOOK_SECRET;
    const raw = JSON.stringify({ id: "evt_1", eventType: "refund.created", object: {} });
    const res = await post(raw, { "creem-signature": sign(raw, "") });
    expect(res.status).toBe(503);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("verifies the raw body: 200 for a signed unknown event, 401 unsigned or wrong, never CORS", async () => {
    process.env.CREEM_WEBHOOK_SECRET = SECRET;
    const raw = JSON.stringify({ id: "evt_route", eventType: "refund.created", object: {} });
    const ok = await post(raw, { "creem-signature": sign(raw) });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ received: true });
    expect(ok.headers.get("access-control-allow-origin")).toBeNull();
    const none = await post(raw);
    expect(none.status).toBe(401);
    const bad = await post(raw, { "creem-signature": sign(raw, "nope") });
    expect(bad.status).toBe(401);
    const text = JSON.stringify(await bad.json());
    expect(text).not.toContain(SECRET);
    expect(text).toMatch(/"error"/);
  });

  it("next.config gives the webhook no CORS headers", async () => {
    const config = (await import("../next.config")).default;
    const rules = (await config.headers!()) as { source: string }[];
    expect(rules.some((r) => r.source.startsWith("/api/creem"))).toBe(false);
  });
});

describe("end to end with the merged negotiation engine (Creem faked)", () => {
  let seq = 0;
  const say = (text: string): ModelReply => ({ text, toolCalls: [], stop: "end" });
  const call = (name: string, input: unknown): ModelReply => ({
    text: "",
    toolCalls: [{ id: `c_${++seq}`, name, input }],
    stop: "tool_use",
  });
  function model(steps: ModelReply[]): ModelClient & { seen: string[] } {
    const queue = [...steps];
    const seen: string[] = [];
    return {
      seen,
      async complete(request) {
        seen.push(JSON.stringify({ ...request, signal: undefined }));
        return queue.shift() ?? say("Happy to help.");
      },
    };
  }
  // Same path as the engine's own happy-path test: concession, checked price, close.
  const SCRIPT = (quantity: number): ModelReply[] => [
    call("offer_concession", { kind: "free_shipping" }),
    say("I can include free shipping at €89.00. Does that work?"),
    call("propose_price", { unitPriceCents: 8100 }),
    say("With free shipping, I can do €81.00 if you order today."),
    call("close_deal", { unitPriceCents: 8100, quantity }),
  ];
  async function negotiate(engine: ReturnType<typeof createNegotiationEngine>, id: string, quantity: number) {
    await engine.postBuyerMessage(id, { text: "Too expensive. What can you do?" });
    await engine.postBuyerMessage(id, { text: "Still too much." });
    return engine.postBuyerMessage(id, { text: `I accept €81.00 per unit for ${quantity} units.` });
  }
  const market: EngineOptions["market"] = {
    checkCompetitorClaim: async () => {
      throw new NotImplementedError(2, "x");
    },
  };

  it("a closed negotiation gets one https checkout_link at the agreed total; a valid webhook shows it paid", async () => {
    const checkout = service();
    const m = model(SCRIPT(2));
    const engine = createNegotiationEngine({ db, getModel: () => m, checkout, market });
    const start = await engine.startNegotiation({ productId: BASE, buyerKind: "agent", channel: "mcp" });
    const id = start.negotiation.id;
    let view = await negotiate(engine, id, 2);

    const links = view.messages.filter((x) => x.kind === "checkout_link");
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ role: "system" });
    expect(links[0]!.checkoutUrl).toMatch(/^https:\/\//);
    expect(view.messages.some((x) => /being prepared/i.test(x.text))).toBe(false);
    expect(creemCalls).toHaveLength(1);
    expect(creemCalls[0]!.body).toMatchObject({ units: 2, custom_price: 8100, product_id: CREEM_PRODUCT });
    expect(m.seen.join("\n")).not.toContain(links[0]!.checkoutUrl!);

    // A later buyer message does not create a second link or a second Creem call.
    view = await engine.postBuyerMessage(id, { text: "Where is the link?" });
    expect(view.messages.filter((x) => x.kind === "checkout_link")).toHaveLength(1);
    expect(creemCalls).toHaveLength(1);

    const raw = completed(dealRow(view.deal!.id).creem_checkout_id!,{ amount: 16200 });
    await checkout.handleCreemWebhook(raw, sign(raw));
    await checkout.handleCreemWebhook(raw, sign(raw));
    view = (await engine.getNegotiation(id))!;
    expect(view.negotiation.status).toBe("paid");
    expect(view.deal!.status).toBe("paid");
    expect(view.messages.filter((x) => x.kind === "payment_confirmed")).toHaveLength(1);
  });

  it("when Creem is down the chat says the link is being prepared, and the next message posts it", async () => {
    stubCreem(() => new Response("down", { status: 503 }));
    const checkout = service();
    const m = model(SCRIPT(1));
    const engine = createNegotiationEngine({ db, getModel: () => m, checkout, market });
    const id = (await engine.startNegotiation({ productId: BASE, buyerKind: "agent", channel: "mcp" })).negotiation.id;
    let view = await negotiate(engine, id, 1);
    expect(view.messages.some((x) => /being prepared/i.test(x.text))).toBe(true);
    expect(view.messages.filter((x) => x.kind === "checkout_link")).toHaveLength(0);
    // The engine's console.error must not print the API key.
    const logged = JSON.stringify((console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls, (_k, v: unknown) =>
      v instanceof Error ? { m: v.message, s: v.stack } : v,
    );
    expect(logged).not.toContain(API_KEY);

    stubCreem();
    view = await engine.postBuyerMessage(id, { text: "Link?" });
    expect(view.messages.filter((x) => x.kind === "checkout_link")).toHaveLength(1);
  });
});
