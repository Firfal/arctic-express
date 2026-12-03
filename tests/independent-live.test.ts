/**
 * Independent tests (second agent) for PR #41, issue #36: the public /live feed.
 * Covers what leaves the server (no cost, margin, floor, secret or raw audit record),
 * the import graph, MCP-call attribution, the audit reader on bad or big files,
 * the cost of one poll, rendering safety and read-only behaviour.
 * No real service is called; the database and the audit file live in a temp folder.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import type { Message, NegotiationView } from "@/lib/contract";
import { buildLiveFeed, type LiveAuditEntry, type LiveEvent, type LiveFeedResponse } from "@/features/live/feed";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIR = mkdtempSync(join(tmpdir(), "arctic-live-"));
process.env.DATABASE_PATH = join(DIR, "live.db");
process.env.MCP_AUDIT_PATH = join(DIR, "audit.jsonl");

// Distinctive pricing rules: none of these may reach the public feed.
const RULES = { production: 24681, shipping: 3697, margin: 5813 };
const FLOOR = RULES.production + RULES.shipping + RULES.margin; // 34191
const LIST = 49900;
const AGREED = 41337;

const T = (seconds: number, ms = 0) =>
  `2026-12-03T10:00:${seconds.toString().padStart(2, "0")}.${ms.toString().padStart(3, "0")}Z`;

function view(id: string, createdAt: string, messages: Message[] = [], channel: "mcp" | "widget" = "mcp"): NegotiationView {
  return {
    negotiation: {
      id, productId: "prod_1", buyerKind: "agent", channel, buyerLabel: null,
      status: "open", createdAt, updatedAt: createdAt,
    },
    product: {
      id: "prod_1", storeId: "store_1", name: "Merino base layer", description: "",
      imageUrl: null, listPriceCents: 8900, currency: "EUR", creemProductId: "creem_prod_secret", updatedAt: T(0),
    },
    messages,
    deal: null,
  };
}

function msg(id: string, at: string, role: Message["role"], text: string, extra: Partial<Message> = {}): Message {
  return { id, negotiationId: "neg", role, kind: "text", text, checkoutUrl: null, createdAt: at, ...extra };
}

function call(callId: string, at: string, tool: string, buyerId: string, outcome = "ok"): LiveAuditEntry[] {
  return [
    { at, callId, phase: "attempt", buyerId, tool, outcome: "unavailable" },
    { at, callId, phase: "completed", buyerId, tool, outcome },
  ];
}

const mcpCodes = (feed: LiveFeedResponse, id: string) =>
  feed.negotiations
    .find((n) => n.id === id)!
    .items.filter((i): i is LiveEvent => i.type === "event" && i.kind === "mcp_call")
    .map((i) => `${i.code}`);

/** Every module reachable from an entry, following `@/` and relative imports. */
function importGraph(entries: string[]): Set<string> {
  const seen = new Set<string>();
  const exts = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
  const resolveSpec = (from: string, spec: string): string | null => {
    let base: string;
    if (spec.startsWith("@/")) base = join(ROOT, "src", spec.slice(2));
    else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
    else return null;
    for (const ext of exts) {
      const p = base + ext;
      if (existsSync(p) && statSync(p).isFile()) return p;
    }
    return null;
  };
  const stack = entries.map((e) => join(ROOT, e));
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/(?:import|export)[^"';]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s+["']([^"']+)["']/g)) {
      const target = resolveSpec(file, m[1] ?? m[2] ?? m[3] ?? "");
      if (target && /\.(ts|tsx)$/.test(target)) stack.push(target);
    }
  }
  return seen;
}

describe("leak: /api/live against a seeded database with distinctive pricing rules", () => {
  let json = "";
  let sql: string[] = [];

  beforeAll(async () => {
    const { getDb } = await import("@/lib/db");
    const { seedDemoStore, DEMO_PRODUCTS } = await import("@/lib/db/seed");
    const store = await import("@/features/negotiation/store");
    const db = getDb();
    seedDemoStore(db);
    const productId = DEMO_PRODUCTS[0]!.id;
    db.prepare("UPDATE products SET list_price_cents = ? WHERE id = ?").run(LIST, productId);
    db.prepare(
      "UPDATE pricing_rules SET production_cost_cents = ?, shipping_cost_cents = ?, min_margin_cents = ? WHERE product_id = ?",
    ).run(RULES.production, RULES.shipping, RULES.margin, productId);

    const id = store.insertNegotiation(db, {
      productId, buyerKind: "agent", channel: "mcp",
      buyerLabel: '<img src=x onerror=alert(1)><script>alert("x")</script>',
    });
    store.insertMessage(db, id, { role: "buyer", text: '<script>alert(1)</script><a href="javascript:alert(1)">x</a>' });
    store.insertMessage(db, id, {
      role: "system",
      text: "Price check: ShopX sells this at €450.00. Source: javascript:alert(1)",
    });
    expect(store.insertDeal(db, id, { unitPriceCents: AGREED, quantity: 1, concessions: ["free_shipping"] })).toBe(true);
    store.insertMessage(db, id, {
      role: "system", kind: "checkout_link", text: "Your payment link is ready.",
      checkoutUrl: "https://checkout.creem.io/ch_test_pending",
    });

    writeFileSync(
      process.env.MCP_AUDIT_PATH!,
      [
        { at: new Date().toISOString(), callId: "c1", phase: "attempt", buyerId: "b1", tool: "send_message", outcome: "unavailable",
          // Extra fields a future writer might add: they must not be forwarded.
          args: { text: "secret body" }, sessionId: "mcp-session-SECRET", apiKey: "sk_live_SECRET" },
      ].map((e) => JSON.stringify(e)).join("\n") + "\n",
    );

    // Record every SQL statement the feed prepares.
    const original = db.prepare.bind(db);
    sql = [];
    (db as unknown as { prepare: (s: string) => unknown }).prepare = (s: string) => {
      sql.push(s);
      return original(s);
    };
    const { GET } = await import("@/app/api/live/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    json = await res.text();
    (db as unknown as { prepare: typeof original }).prepare = original;
  });

  it("carries the public prices and nothing derived from the pricing rules", () => {
    expect(json).toContain(String(LIST));
    expect(json).toContain(String(AGREED));
    for (const n of [RULES.production, RULES.shipping, RULES.margin, FLOOR]) {
      expect(json).not.toMatch(new RegExp(`(?<![0-9A-Za-z])${n}(?![0-9A-Za-z])`));
      const euros = `${Math.trunc(n / 100)}.${String(n % 100).padStart(2, "0")}`;
      expect(json).not.toContain(euros);
    }
    expect(json).not.toMatch(/floor|margin|production_cost|shipping_cost|min_margin|cost_cents/i);
  });

  it("never queries pricing_rules or any admin table", () => {
    expect(sql.length).toBeGreaterThan(0);
    expect(sql.join("\n")).not.toMatch(/pricing_rules|market_briefs|price_changes|admin/i);
  });

  it("carries no secret, session id, raw audit field or Creem product id", () => {
    expect(json).not.toMatch(/SECRET|secret body|sk_live|sessionId|Mcp-Session|apiKey|webhook|creem_prod|creemProductId/i);
    expect(json).not.toMatch(/"(args|arguments|input|body|params|phase|outcome|buyerId|callId)"/);
  });

  it("output keys are an allowlist (nothing else can ride along)", () => {
    const feed = JSON.parse(json) as LiveFeedResponse;
    expect(Object.keys(feed).sort()).toEqual(["generatedAt", "negotiations"]);
    const allowedN = ["agreedPriceCents", "buyerKind", "buyerLabel", "channel", "createdAt", "id", "items",
      "lastActivityAt", "listPriceCents", "productName", "quantity", "status"];
    const allowedItem = ["at", "code", "count", "detail", "id", "kind", "link", "role", "running", "text", "title", "type"];
    for (const n of feed.negotiations) {
      expect(Object.keys(n).every((k) => allowedN.includes(k))).toBe(true);
      for (const item of n.items) expect(Object.keys(item).every((k) => allowedItem.includes(k))).toBe(true);
    }
  });

  it("a price-check source that is not http(s) never becomes a link", () => {
    const feed = JSON.parse(json) as LiveFeedResponse;
    const links = feed.negotiations.flatMap((n) => n.items).flatMap((i) => (i.type === "event" && i.link ? [i.link.url] : []));
    for (const url of links) expect(url).toMatch(/^https?:\/\//);
  });

  it("shows checkout readiness while keeping the buyer's payment URL private", () => {
    const feed = JSON.parse(json) as LiveFeedResponse;
    expect(feed.negotiations[0]?.items).toContainEqual(
      expect.objectContaining({ kind: "checkout_created", link: null }),
    );
    expect(json).not.toContain("https://checkout.creem.io/ch_test_pending");
  });
});

describe("leak: import graph of /live and /api/live", () => {
  const FORBIDDEN = [/lib\/pricing\/floor/, /lib\/pricing\/rules/, /lib\/admin-contract/, /lib\/db\/seed/, /features\/admin/];
  for (const entry of ["src/app/live/page.tsx", "src/app/api/live/route.ts"]) {
    it(`${entry} reaches no forbidden module, directly or transitively`, () => {
      const graph = [...importGraph([entry])].map((p) => p.slice(ROOT.length));
      expect(graph.length).toBeGreaterThan(2);
      expect(graph.filter((p) => FORBIDDEN.some((re) => re.test(p)))).toEqual([]);
    });
  }
  it("the client component never imports the server feed module", () => {
    const graph = [...importGraph(["src/features/live/LiveFeed.tsx"])].map((p) => p.slice(ROOT.length));
    expect(graph.some((p) => /lib\/db|agent-access|negotiation\/store/.test(p))).toBe(false);
  });
});

describe("attribution of MCP calls by time", () => {
  it("DEFECT: two agents starting 20 ms apart get each other's tool calls", () => {
    // Agent A connected first (list_products), then B and A start almost together.
    // Each start runs synchronously: audit attempt, then insert, so the order is B, neg_b, A, neg_a.
    const audit = [
      ...call("a0", T(0), "list_products", "buyer_a"),
      ...call("b1", T(1, 0), "start_negotiation", "buyer_b"),
      ...call("a1", T(1, 20), "start_negotiation", "buyer_a"),
      ...call("b2", T(2), "send_message", "buyer_b"),
      ...call("a2", T(3), "get_checkout_link", "buyer_a"),
    ];
    const feed = buildLiveFeed([view("neg_a", T(1, 21)), view("neg_b", T(1, 1))], audit, T(4));
    expect(mcpCodes(feed, "neg_a")).toContain("get_checkout_link");
    expect(mcpCodes(feed, "neg_b")).toContain("send_message");
    expect(mcpCodes(feed, "neg_b")).not.toContain("get_checkout_link");
  });

  it("one agent with three negotiations: each call goes to the one it started last", () => {
    const audit = [
      ...call("s1", T(1), "start_negotiation", "buyer_a"),
      ...call("m1", T(2), "send_message", "buyer_a"),
      ...call("s2", T(10), "start_negotiation", "buyer_a"),
      ...call("m2", T(11), "get_negotiation", "buyer_a"),
      ...call("s3", T(20), "start_negotiation", "buyer_a"),
      ...call("m3", T(21), "get_order_status", "buyer_a"),
    ];
    const feed = buildLiveFeed(
      [view("n3", T(20, 5)), view("n2", T(10, 5)), view("n1", T(1, 5))], audit, T(30),
    );
    expect(mcpCodes(feed, "n1")).toEqual(["start_negotiation", "send_message"]);
    expect(mcpCodes(feed, "n2")).toEqual(["start_negotiation", "get_negotiation"]);
    expect(mcpCodes(feed, "n3")).toEqual(["start_negotiation", "get_order_status"]);
  });

  it("a widget negotiation created in the same second never receives MCP calls", () => {
    const audit = call("s1", T(1), "start_negotiation", "buyer_a");
    const feed = buildLiveFeed([view("w", T(1, 1), [], "widget")], audit, T(2));
    expect(feed.negotiations[0]!.items).toEqual([]);
  });
});

describe("readAudit on a missing, empty, corrupt or huge file", () => {
  it("missing and empty files give no records", async () => {
    const { readAudit } = await import("@/features/agent-access/audit");
    const path = join(DIR, "audit-edge.jsonl");
    process.env.MCP_AUDIT_PATH = path;
    rmSync(path, { force: true });
    expect(readAudit()).toEqual([]);
    writeFileSync(path, "");
    expect(readAudit()).toEqual([]);
  });

  it("corrupt lines are skipped, good lines kept", async () => {
    const { readAudit } = await import("@/features/agent-access/audit");
    const path = join(DIR, "audit-corrupt.jsonl");
    process.env.MCP_AUDIT_PATH = path;
    const good = { at: T(1), callId: "c", phase: "attempt", buyerId: "b", tool: "send_message", outcome: "ok" };
    writeFileSync(path, [
      "{not json", "null", "42", '"str"', "[]", JSON.stringify({ ...good, phase: "weird" }),
      JSON.stringify({ ...good, at: 5 }), "\u0000\u0000", JSON.stringify(good), '{"at":"x","callId',
    ].join("\n"));
    expect(readAudit()).toEqual([good]);
  });

  it("a 50 MB audit file: one poll's read stays bounded (measured)", async () => {
    const { readAudit } = await import("@/features/agent-access/audit");
    const path = join(DIR, "audit-big.jsonl");
    process.env.MCP_AUDIT_PATH = path;
    const line = JSON.stringify({ at: T(1), callId: "c".repeat(36), phase: "completed", buyerId: "b".repeat(36), tool: "send_message", outcome: "ok" });
    const lines = Math.ceil((50 * 1024 * 1024) / (line.length + 1));
    writeFileSync(path, `${line}\n`.repeat(lines));
    const start = performance.now();
    const rows = readAudit();
    const ms = performance.now() - start;
    console.log(`[live] readAudit on ${statSync(path).size} bytes: ${ms.toFixed(1)} ms, ${rows.length} rows`);
    expect(rows.length).toBe(2000);
    rmSync(path, { force: true });
  });
});

describe("cost of one poll with 200 negotiations and 5,000 audit lines", () => {
  it("buildLiveFeed and GET /api/live stay well under the 1 s poll interval", async () => {
    const views: NegotiationView[] = [];
    const audit: LiveAuditEntry[] = [];
    for (let i = 0; i < 200; i++) {
      const at = new Date(Date.parse(T(0)) + i * 10_000).toISOString();
      views.push(view(`n${i}`, at, Array.from({ length: 10 }, (_, k) => msg(`m${i}_${k}`, at, k % 2 ? "seller" : "buyer", "hello"))));
      audit.push(...call(`s${i}`, at, "start_negotiation", `b${i}`));
      for (let k = 0; k < 11; k++) audit.push(...call(`c${i}_${k}`, at, "send_message", `b${i}`));
    }
    expect(audit.length).toBe(4800);
    let start = performance.now();
    buildLiveFeed(views.reverse(), audit, T(0));
    const pure = performance.now() - start;

    const { getDb } = await import("@/lib/db");
    const store = await import("@/features/negotiation/store");
    const { DEMO_PRODUCTS } = await import("@/lib/db/seed");
    const db = getDb();
    for (let i = 0; i < 200; i++) {
      const id = store.insertNegotiation(db, { productId: DEMO_PRODUCTS[1]!.id, buyerKind: "agent", channel: "mcp" });
      for (let k = 0; k < 10; k++) store.insertMessage(db, id, { role: k % 2 ? "seller" : "buyer", text: "hello" });
    }
    const path = join(DIR, "audit-5000.jsonl");
    writeFileSync(path, audit.slice(0, 5000).map((e) => JSON.stringify(e)).join("\n") + "\n");
    process.env.MCP_AUDIT_PATH = path;
    const { GET } = await import("@/app/api/live/route");
    await GET();
    start = performance.now();
    const res = await GET();
    const route = performance.now() - start;
    const body = (await res.json()) as LiveFeedResponse;
    console.log(`[live] buildLiveFeed 200 negs/4800 lines: ${pure.toFixed(1)} ms; GET: ${route.toFixed(1)} ms, ${body.negotiations.length} negotiations`);
    expect(body.negotiations.length).toBe(30);
    expect(pure).toBeLessThan(250);
    expect(route).toBeLessThan(250);
  });
});

describe("read-only", () => {
  const snapshot = async () => {
    const { getDb } = await import("@/lib/db");
    const db = getDb();
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
    const h = createHash("sha256");
    for (const t of tables) h.update(t + JSON.stringify(db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all()));
    return h.digest("hex");
  };

  it("the route exports GET only, and GET changes neither the database nor the audit file", async () => {
    const route = await import("@/app/api/live/route");
    const methods = Object.keys(route).filter((k) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(k));
    expect(methods).toEqual(["GET"]);
    const path = join(DIR, "audit-ro.jsonl");
    writeFileSync(path, call("c", T(1), "send_message", "b").map((e) => JSON.stringify(e)).join("\n") + "\n");
    process.env.MCP_AUDIT_PATH = path;
    const before = { db: await snapshot(), audit: readFileSync(path, "utf8") };
    for (let i = 0; i < 3; i++) {
      const res = await route.GET();
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    expect(await snapshot()).toBe(before.db);
    expect(readFileSync(path, "utf8")).toBe(before.audit);
  });
});

describe("rendering safety (source level: no HTML injection path)", () => {
  it("LiveFeed renders text only, and links only from server-built citation fields", () => {
    const src = readFileSync(join(ROOT, "src/features/live/LiveFeed.tsx"), "utf8");
    expect(src).not.toMatch(/dangerouslySetInnerHTML|innerHTML|eval\(|new Function/);
    expect([...src.matchAll(/href=\{([^}]+)\}/g)].map((m) => m[1])).toEqual(["source.sourceUrl", "item.link.url"]);
    expect(src).toMatch(/rel="noreferrer"/);
  });

  it("buyer text with HTML stays a plain string message; tool names outside the whitelist are not echoed as titles", () => {
    const html = '<script>alert(1)</script><a href="javascript:alert(1)">x</a>' + "A".repeat(100_000);
    const feed = buildLiveFeed(
      [view("n", T(1, 5), [msg("m", T(2), "buyer", html)])],
      [...call("s", T(1), "start_negotiation", "b"), ...call("x", T(3), "<img src=x onerror=alert(1)>", "b")],
      T(4),
    );
    const items = feed.negotiations[0]!.items;
    expect(items.find((i) => i.type === "message")).toMatchObject({ text: html });
    const odd = items.find((i) => i.type === "event" && i.id === "call:x") as LiveEvent;
    expect(odd.title).toBe("Buyer agent called an unknown tool");
  });
});
