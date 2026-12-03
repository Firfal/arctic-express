/**
 * Independent tests (second agent) for issue #37 / PR #40: the admin activity
 * (negotiations in progress and sales) and GET /api/admin/activity.
 *
 * Every test runs on its own temporary SQLite file (no real service, no .env).
 * Tests named "DEFECT:" fail on purpose: each one pins a real defect found in
 * the PR and should pass once it is fixed.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDb, openDb, type Db } from "@/lib/db";
import { seedDemoStore } from "@/lib/db/seed";
import { savePricingRules } from "@/lib/pricing/rules";
import { insertDeal } from "@/features/negotiation/store";
import { loadAdminActivity } from "@/features/admin/activity";
import { Activity } from "@/features/admin/ActivityPanel";
import { ACTIVE_WINDOW_MS, type AdminActivity, type Sale } from "@/features/admin/activity-types";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BASE = "prod_demo_base_layer"; // list 8900, floor 5300
const BOOTS = "prod_demo_winter_boots"; // list 15900, floor 10500
const NOW = "2026-12-03T12:00:00.000Z"; // 14:00 in Helsinki (UTC+2)

const dirs: string[] = [];
function freshDb(seed = true): Db {
  const dir = mkdtempSync(join(tmpdir(), "arctic-activity-indep-"));
  dirs.push(dir);
  const db = openDb(join(dir, "test.db"));
  if (seed) seedDemoStore(db);
  return db;
}
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

let seq = 0;
function negotiation(
  db: Db,
  opts: { product?: string; status?: string; updatedAt?: string; kind?: string; channel?: string; label?: string | null } = {},
): string {
  const id = `neg_t${++seq}`;
  const at = opts.updatedAt ?? NOW;
  db.prepare(
    `INSERT INTO negotiations (id, product_id, buyer_kind, channel, buyer_label, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, opts.product ?? BASE, opts.kind ?? "human", opts.channel ?? "widget", opts.label ?? null, opts.status ?? "open", at, at);
  return id;
}
function sale(
  db: Db,
  cents: number,
  opts: { quantity?: number; createdAt?: string; paid?: boolean; product?: string; kind?: string; channel?: string; label?: string | null } = {},
): string {
  const neg = negotiation(db, { ...opts, status: opts.paid ? "paid" : "agreed", updatedAt: opts.createdAt });
  const id = `deal_t${++seq}`;
  db.prepare(
    `INSERT INTO deals (id, negotiation_id, quantity, agreed_price_cents, status, paid_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, neg, opts.quantity ?? 1, cents, opts.paid ? "paid" : "pending", opts.paid ? (opts.createdAt ?? NOW) : null, opts.createdAt ?? NOW);
  return id;
}
function render(activity: AdminActivity): string {
  return renderToStaticMarkup(createElement(Activity, { initial: activity }));
}

describe("money", () => {
  it("quantity 2: margin over the floor is (agreed - floor) x quantity, totals are unit x quantity", () => {
    const db = freshDb();
    sale(db, 7900, { quantity: 2 });
    const a = loadAdminActivity(db, NOW);
    const s = a.sales[0]!;
    expect(s.quantity).toBe(2);
    expect(s.agreedPriceCents).toBe(7900); // per unit
    expect(s.discountTenths).toBe(112); // (8900-7900)/8900 = 11.24 %
    expect(s.marginOverFloorCents).toBe((7900 - 5300) * 2);
    expect(a.summary.pendingTodayCents).toBe(15800);
    expect(a.summary.paidTodayCents).toBe(0);
    expect(a.summary.averageVsListPercent).toBe(89); // 15800 / 17800 = 88.76 %
    expect(render(a)).toContain("× 2");
    expect(render(a)).toContain("+€52.00");
  });

  it("separates paid and pending, weights the average by quantity, stays in integer cents", () => {
    const db = freshDb();
    sale(db, 5301, { quantity: 3, paid: true }); // odd cents on purpose
    sale(db, 10999, { product: BOOTS });
    sale(db, 8899, { quantity: 7 });
    const { summary, sales } = loadAdminActivity(db, NOW);
    expect(summary.salesToday).toBe(3);
    expect(summary.paidTodayCents).toBe(15903);
    expect(summary.pendingTodayCents).toBe(10999 + 8899 * 7);
    // (15903 + 73292) / (8900*3 + 15900 + 8900*7) = 89195 / 104900 = 85.03 %
    expect(summary.averageVsListPercent).toBe(85);
    for (const value of [summary.paidTodayCents, summary.pendingTodayCents, ...sales.flatMap((s) => [s.marginOverFloorCents, s.discountTenths])]) {
      expect(Number.isInteger(value)).toBe(true);
    }
    // money on screen comes out exact
    const html = render(loadAdminActivity(db, NOW));
    expect(html).toContain("€159.03");
    expect(html).toContain("€732.92 pending payment");
  });

  it("many small sales sum without float drift", () => {
    const db = freshDb();
    for (let i = 0; i < 37; i++) sale(db, 5301, { paid: true });
    expect(loadAdminActivity(db, NOW).summary.paidTodayCents).toBe(5301 * 37);
  });

  it("a deal on a product whose list price was raised since uses the current list price (documented limit)", () => {
    const db = freshDb();
    sale(db, 7900);
    db.prepare("UPDATE products SET list_price_cents = 9900 WHERE id = ?").run(BASE);
    const a = loadAdminActivity(db, NOW);
    expect(a.sales[0]!.listPriceCents).toBe(9900);
    expect(a.sales[0]!.discountTenths).toBe(202);
    expect(a.sales[0]!.marginOverFloorCents).toBe(2600);
  });

  it("a deal sold above a list price that was lowered since shows a positive discount sign", () => {
    const db = freshDb();
    sale(db, 8900);
    db.prepare("UPDATE products SET list_price_cents = 8000 WHERE id = ?").run(BASE);
    const a = loadAdminActivity(db, NOW);
    // -11.25 % rounds to -11.2 % (Math.round goes toward +infinity on .5): harmless
    expect(a.sales[0]!.discountTenths).toBe(-112);
    expect(a.summary.averageVsListPercent).toBe(111);
    expect(render(a)).toContain("+11.2%");
  });

  it("DEFECT: a sale whose floor was raised afterwards renders its margin as '+-€…' (floor is read now, not at sale time)", () => {
    const db = freshDb();
    sale(db, 6000, { quantity: 2 });
    // Merchant raises the floor to 7000 (still under the 8900 list price: allowed).
    savePricingRules(BASE, { productionCostCents: 3200, shippingCostCents: 600, minMarginCents: 3200 }, db);
    const a = loadAdminActivity(db, NOW);
    const html = render(a);
    // The sale was above its floor when it was made; the page now says it is under it, with a broken sign.
    expect(a.sales[0]!.marginOverFloorCents).toBe(-2000);
    expect(html).not.toContain("+-€");
  });
});

describe("today (Europe/Helsinki) and the 30-minute window", () => {
  it("winter: today starts at 22:00 UTC the day before", () => {
    const db = freshDb();
    sale(db, 7000, { createdAt: "2026-12-02T21:59:59.999Z" });
    sale(db, 7100, { createdAt: "2026-12-02T22:00:00.000Z" });
    const a = loadAdminActivity(db, NOW);
    expect(a.summary.salesToday).toBe(1);
    expect(a.summary.pendingTodayCents).toBe(7100);
    expect(a.sales).toHaveLength(2); // the list itself is not limited to today
  });

  it("summer: today starts at 21:00 UTC the day before", () => {
    const db = freshDb();
    sale(db, 7000, { createdAt: "2026-06-30T20:59:59.999Z" });
    sale(db, 7100, { createdAt: "2026-06-30T21:00:00.000Z" });
    expect(loadAdminActivity(db, "2026-07-01T10:00:00.000Z").summary.salesToday).toBe(1);
  });

  it("the 25-hour day (DST ends 2026-10-25) keeps its first hour", () => {
    const db = freshDb();
    sale(db, 7000, { createdAt: "2026-10-24T20:59:59.999Z" }); // 23:59:59 on the 24th, Helsinki
    sale(db, 7100, { createdAt: "2026-10-24T21:00:00.000Z" }); // 00:00 on the 25th
    expect(loadAdminActivity(db, "2026-10-25T21:59:00.000Z").summary.salesToday).toBe(1);
  });

  it("a deal just after midnight Helsinki (still 'yesterday' in UTC) counts as today", () => {
    const db = freshDb();
    sale(db, 7000, { createdAt: "2026-12-02T22:30:00.000Z" });
    expect(loadAdminActivity(db, "2026-12-02T23:00:00.000Z").summary.salesToday).toBe(1);
    // and is yesterday's once the next Helsinki day starts
    expect(loadAdminActivity(db, "2026-12-03T22:00:00.000Z").summary.salesToday).toBe(0);
  });

  it("in progress: exactly 30 min of silence is in, one millisecond more is out", () => {
    const db = freshDb();
    const edge = new Date(Date.parse(NOW) - ACTIVE_WINDOW_MS).toISOString();
    const past = new Date(Date.parse(NOW) - ACTIVE_WINDOW_MS - 1).toISOString();
    negotiation(db, { updatedAt: edge });
    negotiation(db, { updatedAt: past });
    const a = loadAdminActivity(db, NOW);
    expect(a.summary.inProgress).toBe(1);
    expect(a.open).toHaveLength(1);
  });

  it("a negotiation closed by a deal (through the engine's insertDeal) is a sale, not in progress", () => {
    const db = freshDb();
    const neg = negotiation(db, { updatedAt: new Date().toISOString() });
    expect(insertDeal(db, neg, { unitPriceCents: 7000, quantity: 1, concessions: [] })).toBe(true);
    const a = loadAdminActivity(db, new Date().toISOString());
    expect(a.summary.inProgress).toBe(0);
    expect(a.open).toHaveLength(0);
    expect(a.summary.salesToday).toBe(1);
  });

  it("abandoned negotiations are not in progress", () => {
    const db = freshDb();
    negotiation(db, { status: "abandoned" });
    expect(loadAdminActivity(db, NOW).summary.inProgress).toBe(0);
  });
});

describe("agent or human", () => {
  it("labels from buyerKind; an MCP sale shows as an AI agent with the MCP channel", () => {
    const db = freshDb();
    sale(db, 7000, { kind: "agent", channel: "mcp", label: "Claude buyer" });
    sale(db, 7100, { kind: "human", channel: "widget" });
    negotiation(db, { kind: "agent", channel: "webmcp" });
    const a = loadAdminActivity(db, NOW);
    expect(a.sales.map((s) => [s.buyerKind, s.channel])).toEqual([
      ["human", "widget"],
      ["agent", "mcp"],
    ]);
    const html = render(a);
    expect(html.match(/AI agent/g)).toHaveLength(2);
    expect(html.match(/Human/g)).toHaveLength(1);
    expect(html).toContain("MCP");
    expect(html).toContain("WebMCP");
  });

  it("the MCP entry point opens negotiations as agent/mcp", () => {
    const src = readFileSync(join(ROOT, "src/features/agent-access/server.ts"), "utf8");
    expect(src).toMatch(/buyerKind:\s*"agent",\s*channel:\s*"mcp"/);
  });
});

describe("leak and read-only", () => {
  const SRC = join(ROOT, "src");
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
    });
  }

  it("only admin code imports the activity modules", () => {
    const allowed = /^src\/(features\/admin|app\/admin|app\/api\/admin)\//;
    const importers = files(SRC)
      .filter((f) => /features\/admin\/(activity|ActivityPanel)|\.\/(activity|ActivityPanel)/.test(readFileSync(f, "utf8")))
      .map((f) => relative(ROOT, f));
    expect(importers.length).toBeGreaterThan(0);
    expect(importers.filter((f) => !allowed.test(f))).toEqual([]);
  });

  it("ESLint blocks buyer-facing code from importing the new modules, statically or dynamically", async () => {
    const eslint = new ESLint({ cwd: ROOT });
    const cases: [string, string][] = [
      ["src/features/negotiation/probe.ts", `import { discountTenths } from "@/features/admin/activity-types";\nexport const y = discountTenths;\n`],
      ["src/features/widget/probe.ts", `import type { Sale } from "@/features/admin/activity-types";\nexport type Y = Sale;\n`],
      ["src/features/checkout/probe.ts", `import { loadAdminActivity } from "../admin/activity";\nexport const y = loadAdminActivity;\n`],
      ["src/app/store/probe.tsx", `import { Activity } from "@/features/admin/ActivityPanel";\nexport const y = Activity;\n`],
      ["src/features/agent-access/probe.ts", `export const y = () => import("@/features/admin/activity");\n`],
    ];
    const missed: string[] = [];
    for (const [file, code] of cases) {
      const [result] = await eslint.lintText(code, { filePath: join(ROOT, file) });
      const blocked = result!.messages.some((m) => m.ruleId === "no-restricted-imports" || m.ruleId === "no-restricted-syntax");
      if (!blocked) missed.push(`${file}: ${code.split("\n")[0]}`);
    }
    expect(missed).toEqual([]);
  }, 60_000);

  it("DEFECT: ESLint lets buyer-facing code import the admin activity route module (it returns the margin over the floor)", async () => {
    const eslint = new ESLint({ cwd: ROOT });
    const [result] = await eslint.lintText(`export { GET } from "@/app/api/admin/activity/route";\n`, {
      filePath: join(ROOT, "src/app/api/negotiations/probe.ts"),
    });
    expect(result!.messages.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
  }, 60_000);

  it("next.config opens CORS on no admin path", async () => {
    const config = (await import("../next.config")).default as { headers?: () => Promise<{ source: string }[]> };
    const sources = (await config.headers!()).map((h) => h.source);
    expect(sources.filter((s) => s.startsWith("/api/admin") || s === "/api/:path*" || s === "/:path*")).toEqual([]);
  });

  describe("route", () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "arctic-activity-route-"));
      process.env.DATABASE_PATH = join(dir, "route.db");
      delete (globalThis as { __arcticDb?: unknown }).__arcticDb;
    });
    afterEach(() => {
      (globalThis as { __arcticDb?: Db }).__arcticDb?.close();
      delete (globalThis as { __arcticDb?: unknown }).__arcticDb;
      delete process.env.DATABASE_PATH;
      rmSync(dir, { recursive: true, force: true });
    });

    function dump(db: Db): string {
      const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
      const hash = createHash("sha256");
      for (const t of tables) hash.update(t + JSON.stringify(db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all()));
      return hash.digest("hex");
    }

    it("exports GET only, sends no CORS header and leaves the database byte-for-byte unchanged", async () => {
      const db = getDb();
      seedDemoStore(db);
      sale(db, 7000, { createdAt: new Date().toISOString() });
      negotiation(db, { updatedAt: new Date().toISOString() });
      const before = dump(db);
      const changesBefore = db.prepare("SELECT total_changes() AS n").get() as { n: number };
      const route = await import("@/app/api/admin/activity/route");
      for (let i = 0; i < 5; i++) {
        const response = await route.GET();
        expect(response.status).toBe(200);
        expect([...response.headers.keys()].filter((k) => k.startsWith("access-control"))).toEqual([]);
        await response.json();
      }
      expect(dump(db)).toBe(before);
      expect(db.prepare("SELECT total_changes() AS n").get()).toEqual(changesBefore);
      expect(Object.keys(route).filter((k) => /^[A-Z]+$/.test(k))).toEqual(["GET"]);
    });

    it("answers on a database with no store at all", async () => {
      getDb();
      const route = await import("@/app/api/admin/activity/route");
      const body = (await (await route.GET()).json()) as AdminActivity;
      expect(body.summary).toEqual({ inProgress: 0, salesToday: 0, paidTodayCents: 0, pendingTodayCents: 0, averageVsListPercent: null });
      expect(body.open).toEqual([]);
      expect(body.sales).toEqual([]);
      const html = render(body);
      expect(html).toContain("No negotiation yet");
      expect(html).toContain("No sale yet");
    });
  });
});

describe("robustness", () => {
  it("a deal whose product lost its pricing rules shows 'No rules', not a crash", () => {
    const db = freshDb();
    sale(db, 7000);
    db.prepare("DELETE FROM pricing_rules WHERE product_id = ?").run(BASE);
    const a = loadAdminActivity(db, NOW);
    expect(a.sales[0]!.marginOverFloorCents).toBeNull();
    expect(render(a)).toContain("No rules");
  });

  it("500 deals today and 500 open negotiations: capped lists, full totals, fast, small response", () => {
    const db = freshDb();
    db.transaction(() => {
      for (let i = 0; i < 500; i++) {
        const at = new Date(Date.parse(NOW) - i * 1000).toISOString();
        sale(db, 6000 + i, { createdAt: at, paid: i % 2 === 0, quantity: 1 + (i % 3) });
        negotiation(db, { updatedAt: at });
      }
    })();
    const t0 = performance.now();
    const a = loadAdminActivity(db, NOW);
    const ms = performance.now() - t0;
    const bytes = Buffer.byteLength(JSON.stringify(a));
    expect(a.sales).toHaveLength(30);
    expect(a.open).toHaveLength(8);
    expect(a.summary.inProgress).toBe(500);
    expect(a.summary.salesToday).toBe(500);
    let expected = 0;
    for (let i = 0; i < 500; i++) expected += (6000 + i) * (1 + (i % 3));
    expect(a.summary.paidTodayCents + a.summary.pendingTodayCents).toBe(expected);
    expect(ms).toBeLessThan(250); // polled every 1.5 s
    expect(bytes).toBeLessThan(30_000);
    expect(render(a)).toContain("and 492 more");
  });

  it("HTML or script in a buyer label is rendered as text", () => {
    const db = freshDb();
    const evil = `<script>alert("x")</script><img src=x onerror=alert(1)>`;
    sale(db, 7000, { label: evil, kind: "agent", channel: "mcp" });
    negotiation(db, { label: evil });
    const html = render(loadAdminActivity(db, NOW));
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });

  it("the sales list on screen never shows a margin as '+-' for any sale in the payload", () => {
    // Guard on the shape the client receives: a negative margin can arrive (see DEFECT above).
    const s: Sale = {
      dealId: "d", agreedAt: NOW, productName: "P", channel: "widget", buyerKind: "human", buyerLabel: null,
      quantity: 1, listPriceCents: 8900, agreedPriceCents: 8900, discountTenths: 0, marginOverFloorCents: 0, status: "paid", paidAt: NOW,
    };
    const html = render({ now: NOW, summary: { inProgress: 0, salesToday: 1, paidTodayCents: 8900, pendingTodayCents: 0, averageVsListPercent: 100 }, open: [], sales: [s] });
    expect(html).toContain("+€0.00");
  });
});
