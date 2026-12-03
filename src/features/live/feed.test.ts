import { describe, expect, it } from "vitest";
import type { Message, NegotiationView } from "@/lib/contract";
import { openDb } from "@/lib/db";
import { encodeNegotiationResearch, type NegotiationResearchEvent } from "@/lib/negotiation-research";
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
    expect(checkout.link).toBeNull();
    expect(JSON.stringify(n)).not.toContain("https://checkout.creem.io/ch_1");
    expect(JSON.stringify(n)).not.toContain("deal_1");
  });

  it("hides checkout links quoted in messages and supplied as competitor sources", () => {
    const url = "https://checkout.creem.io/test/ch_example";
    const v = view({ buyerLabel: url }, [
      message("m1", T(2), "buyer", `Is ${url} where I pay?`),
      message("m2", T(3), "system", `Price check: ShopX sells this at €84.00. Source: ${url}`),
      message("m3", T(4), "system", `Price check: ShopX sells this at €84.00. Source: https://shopx.example/p/1?next=${encodeURIComponent(url)}#fragment`),
    ]);
    const n = buildLiveFeed([v], [], T(5)).negotiations[0]!;
    expect(n.items[0]).toMatchObject({ text: "Is [link hidden] where I pay?" });
    expect(n.items[1]).toMatchObject({ kind: "claim_checked", link: null });
    expect(n.items[2]).toMatchObject({ kind: "claim_checked", link: { url: "https://shopx.example/p/1", label: "shopx.example" } });
    expect(JSON.stringify(n)).not.toContain(url);
    expect(JSON.stringify(n)).not.toContain(encodeURIComponent(url));
  });

  describe("Keenable research", () => {
    const source = {
      competitorName: "NordShop",
      priceCents: 7400,
      sourceUrl: "https://nordshop.example/item?session=hidden#details",
    };
    const lookup = {
      kind: "researching", id: "research_1", provider: "Keenable", operation: "search",
      query: "Merino base layer at NordShop, EUR retail price.",
      competitorName: "NordShop", claimedPriceCents: 6000,
    } as const;

    function researchMessage(id: string, seconds: number, event: NegotiationResearchEvent) {
      return message(id, T(seconds), "system", encodeNegotiationResearch(event));
    }

    it("keeps a running card at the lookup position and fills it with the verified source", () => {
      const buyer = message("buyer", T(1), "buyer", "NordShop has it for €60.");
      const start = researchMessage("start", 2, lookup);
      const running = buildLiveFeed([view({}, [buyer, start])], [], T(3)).negotiations[0]!.items;
      expect(running[1]).toMatchObject({
        type: "event", kind: "research", id: "msg:start", at: T(2), running: true,
        research: { status: "running", sources: [], lookup: { query: lookup.query, claimedPriceCents: 6000 } },
      });

      const result = researchMessage("done", 4, {
        kind: "research_result", id: lookup.id, provider: "Keenable", status: "found", sources: [source],
      });
      const legacy = message("legacy", T(4), "system", `Price check: NordShop sells this at €74.00. Source: ${source.sourceUrl}`);
      const seller = message("seller", T(5), "seller", "Keenable found €74 at NordShop.");
      const completed = buildLiveFeed([view({}, [buyer, start, result, legacy, seller])], [], T(6)).negotiations[0]!.items;
      expect(completed.map((item) => item.id)).toEqual(["buyer", "msg:start", "seller"]);
      expect(completed[1]).toMatchObject({
        at: T(2), running: false,
        research: {
          status: "found", lookup: { query: lookup.query },
          sources: [{ ...source, sourceUrl: "https://nordshop.example/item" }],
        },
      });
    });

    it("keeps the cached brief and the seller step and shows the reason for an unverified claim", () => {
      const brief = researchMessage("brief", 1, {
        kind: "market_brief", provider: "Keenable",
        sources: [source, { ...source, sourceUrl: "https://checkout.creem.io/private" }],
      });
      const step = researchMessage("guard", 2, { kind: "seller_step", step: "price_guard" });
      const start = researchMessage("start", 3, lookup);
      const result = researchMessage("done", 4, {
        kind: "research_result", id: lookup.id, provider: "Keenable", status: "not_found",
        reason: "No matching listing showed a EUR price.",
      });
      const items = buildLiveFeed([view({}, [brief, step, start, result])], [], T(5)).negotiations[0]!.items;
      expect(items).toMatchObject([
        { title: "Market brief used", research: { status: "brief", sources: [{ competitorName: "NordShop" }] } },
        { kind: "seller_step", title: "Seller agent is checking: price guard" },
        {
          title: "Could not verify this price", running: false,
          research: { status: "not_found", sources: [], reason: "No matching listing showed a EUR price." },
        },
      ]);
    });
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

  it("one connection, two negotiations interleaved: each thread shows only its own calls", () => {
    const one = view({ id: "neg_1", createdAt: T(1, 1), updatedAt: T(1, 1) });
    const two = view({ id: "neg_2", createdAt: T(2, 1), updatedAt: T(2, 1) });
    const other = view({ id: "neg_9", createdAt: T(0, 1), updatedAt: T(0, 1) });
    const named = (callId: string, at: string, tool: string, negotiationId?: string, outcome = "ok", buyerId = "buyer_a"): LiveAuditEntry[] => [
      { at, callId, phase: "attempt", buyerId, tool, outcome: "unavailable" },
      { at, callId, phase: "completed", buyerId, tool, outcome, ...(negotiationId ? { negotiationId } : {}) },
    ];
    const audit = [
      ...named("z1", T(0), "start_negotiation", "neg_9", "ok", "buyer_z"),
      ...named("c0", T(0, 500), "list_products"),
      ...named("c1", T(1), "start_negotiation", "neg_1"),
      ...named("c2", T(2), "start_negotiation", "neg_2"),
      ...named("c3", T(3), "send_message", "neg_1"),
      ...named("c4", T(4), "send_message", "neg_2"),
      ...named("c5", T(5), "get_checkout_link", "neg_1"),
      ...named("c6", T(6), "get_order_status", "neg_2"),
      // Refused: neg_9 belongs to another connection, so the line names no negotiation.
      ...named("c7", T(7), "get_negotiation", undefined, "invalid"),
      ...named("c8", T(8), "get_order_status", "neg_1"),
    ];
    const feed = buildLiveFeed([two, one, other], audit, T(9));
    const thread = (id: string) =>
      events(feed.negotiations.find((n) => n.id === id)!.items).map((e) => (e.kind === "mcp_connected" ? "session" : e.code));

    expect(thread("neg_1")).toEqual(["session", "list_products", "start_negotiation", "send_message", "get_checkout_link", "get_order_status"]);
    expect(thread("neg_2")).toEqual(["session", "start_negotiation", "send_message", "get_order_status", "get_negotiation"]);
    expect(thread("neg_9")).toEqual(["session", "start_negotiation"]);
    // The session line carries the time the connection was first seen, on both threads.
    for (const id of ["neg_1", "neg_2"]) {
      const session = events(feed.negotiations.find((n) => n.id === id)!.items)[0];
      expect(session).toMatchObject({ kind: "mcp_connected", at: T(0, 500) });
    }
  });

  it("old audit lines without the id: later calls still go to the negotiation started last", () => {
    const one = view({ id: "neg_1", createdAt: T(1, 1), updatedAt: T(1, 1) });
    const two = view({ id: "neg_2", createdAt: T(10, 1), updatedAt: T(10, 1) });
    const audit = [
      ...call("c1", T(1), "start_negotiation"),
      ...call("c2", T(2), "send_message"),
      ...call("c3", T(10), "start_negotiation"),
      ...call("c4", T(11), "get_order_status"),
    ];
    const feed = buildLiveFeed([two, one], audit, T(12));
    const codes = (id: string) => events(feed.negotiations.find((n) => n.id === id)!.items).map((e) => e.code);
    expect(codes("neg_1")).toEqual([null, "start_negotiation", "send_message"]);
    expect(codes("neg_2")).toEqual([null, "start_negotiation", "get_order_status"]);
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
