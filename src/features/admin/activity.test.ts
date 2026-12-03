/**
 * Issue #37: the admin activity (negotiations in progress, sales) is read from
 * the database only, and its route is read-only and carries no CORS header.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Db } from "@/lib/db";
import { seedDemoStore } from "@/lib/db/seed";
import { loadAdminActivity } from "./activity";
import { discountTenths, formatAgo, formatDiscount, type AdminActivity } from "./activity-types";

const BASE_LAYER = "prod_demo_base_layer"; // floor 5300, list 8900
const NOW = "2026-12-03T12:00:00.000Z";
let dir: string;
let db: Db;

function negotiation(
  id: string,
  status: string,
  updatedAt: string,
  kind = "human",
  channel = "widget",
  label: string | null = null,
) {
  db.prepare(
    `INSERT INTO negotiations (id, product_id, buyer_kind, channel, buyer_label, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, BASE_LAYER, kind, channel, label, status, updatedAt, updatedAt);
}

function deal(id: string, negotiationId: string, cents: number, quantity: number, createdAt: string) {
  db.prepare(
    `INSERT INTO deals (id, negotiation_id, quantity, agreed_price_cents, created_at) VALUES (?, ?, ?, ?, ?)`,
  ).run(id, negotiationId, quantity, cents, createdAt);
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arctic-activity-"));
  process.env.DATABASE_PATH = join(dir, "test.db");
  delete (globalThis as { __arcticDb?: unknown }).__arcticDb;
  db = getDb();
  seedDemoStore(db);
});

afterAll(() => {
  db.close();
  delete (globalThis as { __arcticDb?: unknown }).__arcticDb;
  delete process.env.DATABASE_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("helpers", () => {
  it("computes and formats a discount", () => {
    expect(discountTenths(8900, 7900)).toBe(112);
    expect(formatDiscount(112)).toBe("−11.2%");
    expect(formatDiscount(100)).toBe("−10%");
    expect(formatDiscount(0)).toBe("0%");
    expect(formatDiscount(-50)).toBe("+5%");
  });

  it("formats a relative time against the server clock", () => {
    expect(formatAgo("2026-12-03T11:59:58.000Z", NOW)).toBe("just now");
    expect(formatAgo("2026-12-03T11:59:18.000Z", NOW)).toBe("42 s ago");
    expect(formatAgo("2026-12-03T11:55:00.000Z", NOW)).toBe("5 min ago");
  });
});

describe("loadAdminActivity", () => {
  it("is empty on a fresh store", () => {
    const activity = loadAdminActivity(db, NOW);
    expect(activity.open).toEqual([]);
    expect(activity.sales).toEqual([]);
    expect(activity.summary).toEqual({
      inProgress: 0,
      salesToday: 0,
      paidTodayCents: 0,
      pendingTodayCents: 0,
      averageVsListPercent: null,
    });
  });

  it("lists open negotiations with recent activity, newest first", () => {
    negotiation("neg_old", "open", "2026-12-03T09:00:00.000Z"); // silent for 3 h: not in progress
    negotiation("neg_a", "open", "2026-12-03T11:50:00.000Z");
    negotiation("neg_b", "open", "2026-12-03T11:59:00.000Z", "agent", "mcp", "Instinct");
    db.prepare(
      `INSERT INTO messages (id, negotiation_id, role, text, created_at) VALUES ('msg_1', 'neg_b', 'buyer', 'hi', ?)`,
    ).run(NOW);

    const { open, summary } = loadAdminActivity(db, NOW);
    expect(open.map((row) => row.id)).toEqual(["neg_b", "neg_a"]);
    expect(summary.inProgress).toBe(2);
    expect(open[0]).toMatchObject({
      channel: "mcp",
      buyerKind: "agent",
      buyerLabel: "Instinct",
      listPriceCents: 8900,
      lastPriceCents: null,
      messageCount: 1,
    });
    expect(open[0]?.productName).toBeTruthy();
  });

  it("lists sales newest first with discount, margin over the floor and payment status", () => {
    negotiation("neg_s1", "agreed", "2026-12-03T10:00:00.000Z", "agent", "mcp", "Instinct");
    deal("deal_1", "neg_s1", 7900, 2, "2026-12-03T10:00:00.000Z");
    negotiation("neg_s2", "agreed", "2026-12-03T11:00:00.000Z");
    deal("deal_2", "neg_s2", 8900, 1, "2026-12-03T11:00:00.000Z");
    negotiation("neg_s0", "agreed", "2026-12-01T11:00:00.000Z"); // another day
    deal("deal_0", "neg_s0", 6000, 1, "2026-12-01T11:00:00.000Z");

    let activity = loadAdminActivity(db, NOW);
    expect(activity.sales.map((row) => row.dealId)).toEqual(["deal_2", "deal_1", "deal_0"]);
    expect(activity.sales[1]).toMatchObject({
      buyerKind: "agent",
      channel: "mcp",
      quantity: 2,
      listPriceCents: 8900,
      agreedPriceCents: 7900,
      discountTenths: 112,
      marginOverFloorCents: (7900 - 5300) * 2,
      status: "pending",
    });
    expect(activity.summary).toMatchObject({
      salesToday: 2,
      paidTodayCents: 0,
      pendingTodayCents: 7900 * 2 + 8900,
      averageVsListPercent: Math.round(((7900 * 2 + 8900) * 100) / (8900 * 3)),
    });
    // An agreed negotiation is a sale, not a negotiation in progress.
    expect(activity.open.some((row) => row.id.startsWith("neg_s"))).toBe(false);

    db.prepare("UPDATE deals SET status = 'paid', paid_at = ? WHERE id = 'deal_1'").run(NOW);
    activity = loadAdminActivity(db, NOW);
    expect(activity.sales[1]).toMatchObject({ status: "paid", paidAt: NOW });
    expect(activity.summary).toMatchObject({ paidTodayCents: 15800, pendingTodayCents: 8900 });
  });
});

describe("GET /api/admin/activity", () => {
  it("answers the activity without CORS headers and exports no writing method", async () => {
    const route = await import("@/app/api/admin/activity/route");
    const response = await route.GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as AdminActivity;
    expect(body.sales).toHaveLength(3);
    expect(Object.keys(route).filter((key) => ["POST", "PUT", "PATCH", "DELETE"].includes(key))).toEqual([]);
  });
});
