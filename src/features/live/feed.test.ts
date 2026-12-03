import { describe, expect, it } from "vitest";
import type { Message, NegotiationView } from "@/lib/contract";
import { openDb } from "@/lib/db";
import { insertDeal, insertMessage, insertNegotiation, listRecentViews } from "@/features/negotiation/store";
import { buildLiveFeed, type LiveAuditEntry, type LiveEvent } from "./feed";

const T = (seconds: number, ms = 0) =>
  `2026-12-03T10:00:${seconds.toString().padStart(2, "0")}.${ms.toString().padStart(3, "0")}Z`;

function message(id: string, at: string, role: Message["role"], text: string, extra: Partial<Message> = {}): Message {
  return { id, negotiationId: "neg_1", role, kind: "text", text, checkoutUrl: null, createdAt: at, ...extra };
}

function view(overrides: Partial<NegotiationView["negotiation"]> = {}, messages: Message[] = []): NegotiationView {
  return {
    negotiation: {
      id: "neg_1",
      productId: "prod_1",
      buyerKind: "agent",
      channel: "mcp",
      buyerLabel: "Instinct",
      status: "open",
      createdAt: T(1, 100),
      updatedAt: T(1, 100),
      ...overrides,
    },
    product: {
      id: "prod_1",
      storeId: "store_1",
      name: "Merino base layer",
      description: "",
      imageUrl: null,
      listPriceCents: 8900,
      currency: "EUR",
      creemProductId: "creem_secret_id",
      updatedAt: T(0),
    },
    messages,
    deal: null,
  };
}

function call(callId: string, at: string, tool: string, buyerId = "buyer_a", outcome = "ok"): LiveAuditEntry[] {
  return [
    { at, callId, phase: "attempt", buyerId, tool, outcome: "unavailable" },
    { at, callId, phase: "completed", buyerId, tool, outcome },
  ];
}

const events = (items: unknown[]) => items.filter((i): i is LiveEvent => (i as LiveEvent).type === "event");

describe("buildLiveFeed", () => {
  it("is empty without negotiations", () => {
    expect(buildLiveFeed([], [], T(0))).toEqual({ generatedAt: T(0), negotiations: [] });
  });

  it("turns the recorded facts into a thread, in order", () => {
    const v = view({ status: "paid", updatedAt: T(30) }, [
      message("m1", T(2), "buyer", "ShopX sells it for 60."),
      message("m2", T(3), "system", "Price check: ShopX sells this at €84.00. Source: https://www.shopx.example/p/1"),
      message("m3", T(4), "seller", "ShopX is at €84. I can do €80 with free shipping."),
      message("m4", T(5), "buyer", "Deal."),
      message("m5", T(6, 500), "seller", "Deal: 2 units of Merino base layer at €80.00 per unit. Thank you!"),
      message("m6", T(7), "system", "Your payment link is ready.", {
        kind: "checkout_link",
        checkoutUrl: "https://checkout.creem.io/ch_1",
      }),
      message("m7", T(30), "system", "Paid — 2 items of Merino base layer.", { kind: "payment_confirmed" }),
    ]);
    v.deal = {
      id: "deal_1",
      negotiationId: "neg_1",
      productId: "prod_1",
      quantity: 2,
      agreedPriceCents: 8000,
      currency: "EUR",
      concessions: ["free_shipping"],
      status: "paid",
      checkoutUrl: "https://checkout.creem.io/ch_1",
      createdAt: T(6),
      paidAt: T(30),
    };
    const n = buildLiveFeed([v], [], T(31)).negotiations[0]!;

    expect(n.status).toBe("paid");
    expect(n.agreedPriceCents).toBe(8000);
    expect(n.items.map((i) => (i.type === "event" ? i.kind : i.role))).toEqual([
      "buyer",
      "claim_checked",
      "seller",
      "buyer",
      "deal_agreed",
      "seller",
      "checkout_created",
      "payment_confirmed",
    ]);
    const [claim, deal, checkout] = events(n.items) as [LiveEvent, LiveEvent, LiveEvent];
    expect(claim.title).toBe("Competitor claim checked with Keenable");
    expect(claim.detail).toBe("ShopX sells this at €84.00.");
    expect(claim.link).toEqual({ url: "https://www.shopx.example/p/1", label: "shopx.example" });
    expect(deal.title).toBe("Offer accepted at €80 per unit");
    expect(deal.detail).toBe("2 units, with free shipping. List price €89.");
    expect(checkout.title).toBe("Creem checkout link created at €160");
    expect(checkout.link?.url).toBe("https://checkout.creem.io/ch_1");
  });

  it("links MCP tool calls to the negotiation their connection started", () => {
    const first = view({}, [message("m1", T(3, 50), "buyer", "Hello")]);
    const second = view({ id: "neg_2", createdAt: T(20, 10), updatedAt: T(20, 10) });
    const human = view({ id: "neg_3", channel: "widget", buyerKind: "human", createdAt: T(1, 100) });
    const audit = [
      ...call("c1", T(0, 900), "list_products"),
      ...call("c2", T(1, 90), "start_negotiation"),
      ...call("c3", T(3), "send_message"),
      ...call("c4", T(4), "get_negotiation"),
      ...call("c5", T(5), "get_negotiation"),
      ...call("c6", T(6), "get_checkout_link", "buyer_a", "limited"),
      ...call("d1", T(20), "start_negotiation", "buyer_b"),
      { at: T(21), callId: "d2", phase: "attempt" as const, buyerId: "buyer_b", tool: "send_message", outcome: "unavailable" },
    ];
    const feed = buildLiveFeed([second, human, first], audit, T(22));
    const byId = (id: string) => feed.negotiations.find((n) => n.id === id)!;

    expect(byId("neg_3").items).toEqual([]);
    expect(byId("neg_1").items.map((i) => (i.type === "event" ? `${i.kind}:${i.code ?? ""}:${i.count}` : i.role))).toEqual([
      "mcp_connected::1",
      "mcp_call:list_products:1",
      "mcp_call:start_negotiation:1",
      "mcp_call:send_message:1",
      "buyer",
      "mcp_call:get_negotiation:2",
      "mcp_call:get_checkout_link:1",
    ]);
    expect(events(byId("neg_1").items).at(-1)?.detail).toBe("Refused: rate limit reached");
    expect(byId("neg_1").lastActivityAt).toBe(T(6));
    const running = events(byId("neg_2").items).at(-1);
    expect(running).toMatchObject({ code: "send_message", running: true });
  });

  it("uses the negotiation id written in the audit line, whatever the timing", () => {
    // Created in the opposite order of the audited calls, 1 ms apart: time alone would swap them.
    const a = view({ id: "neg_a", createdAt: T(1, 1), updatedAt: T(1, 1) });
    const b = view({ id: "neg_b", createdAt: T(1, 2), updatedAt: T(1, 2) });
    const start = (callId: string, buyerId: string, negotiationId: string): LiveAuditEntry[] => [
      { at: T(1), callId, phase: "attempt", buyerId, tool: "start_negotiation", outcome: "unavailable" },
      { at: T(1), callId, phase: "completed", buyerId, tool: "start_negotiation", outcome: "ok", negotiationId },
    ];
    const audit = [
      ...start("b1", "buyer_b", "neg_b"),
      ...start("a1", "buyer_a", "neg_a"),
      ...call("a2", T(2), "get_checkout_link", "buyer_a"),
      ...call("b2", T(3), "send_message", "buyer_b"),
    ];
    const feed = buildLiveFeed([b, a], audit, T(4));
    const codes = (id: string) => events(feed.negotiations.find((n) => n.id === id)!.items).map((e) => e.code);
    expect(codes("neg_a")).toEqual([null, "start_negotiation", "get_checkout_link"]);
    expect(codes("neg_b")).toEqual([null, "start_negotiation", "send_message"]);
  });

  it("shows nothing from the audit trail when no negotiation matches it", () => {
    const feed = buildLiveFeed([view({ createdAt: T(50), updatedAt: T(50) })], call("c1", T(1), "start_negotiation"), T(51));
    expect(feed.negotiations[0]?.items).toEqual([]);
  });

  it("is buyer-safe: no cost, margin, floor or internal product id leaves the feed", () => {
    const text = JSON.stringify(buildLiveFeed([view({}, [message("m1", T(2), "buyer", "Hi")])], [], T(3)));
    expect(text).not.toMatch(/floor|cost|margin|creem_secret_id|storeId/i);
  });
});

describe("listRecentViews", () => {
  it("lists negotiations newest first with messages and deal, and writes nothing", () => {
    const db = openDb(":memory:");
    db.prepare("INSERT INTO stores (id, name, url, created_at) VALUES (?, ?, ?, ?)").run("s", "Shop", "https://shop.example", T(0));
    db.prepare(
      `INSERT INTO products (id, store_id, name, description, list_price_cents, currency, updated_at)
       VALUES ('p', 's', 'Merino base layer', '', 8900, 'EUR', ?)`,
    ).run(T(0));
    db.prepare(
      `INSERT INTO pricing_rules (product_id, production_cost_cents, shipping_cost_cents, min_margin_cents, updated_at)
       VALUES ('p', 3200, 600, 1500, ?)`,
    ).run(T(0));
    expect(listRecentViews(db)).toEqual([]);

    const a = insertNegotiation(db, { productId: "p", buyerKind: "human", channel: "widget" });
    const b = insertNegotiation(db, { productId: "p", buyerKind: "agent", channel: "mcp", buyerLabel: "Instinct" });
    insertMessage(db, a, { role: "buyer", text: "Hello" });
    expect(insertDeal(db, a, { unitPriceCents: 8000, quantity: 1, concessions: ["bundle"] })).toBe(true);

    const before = db.prepare("SELECT total_changes() AS n").get() as { n: number };
    const views = listRecentViews(db);
    const after = db.prepare("SELECT total_changes() AS n").get() as { n: number };

    expect(after.n).toBe(before.n);
    expect(views.map((v) => v.negotiation.id)).toEqual([b, a]);
    expect(views[1]?.messages.map((m) => m.text)).toEqual(["Hello"]);
    expect(views[1]?.deal?.agreedPriceCents).toBe(8000);

    const feed = buildLiveFeed(views, [], T(9));
    expect(feed.negotiations[1]?.status).toBe("awaiting_payment");
    expect(JSON.stringify(feed)).not.toMatch(/3200|1500|floor|cost|margin/i);
  });
});
