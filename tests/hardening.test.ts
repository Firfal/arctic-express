/**
 * Guards added after the independent review of #11 that its tests do not pin
 * down exactly: moving rules and list price together, and deleting.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/lib/db";
import { seedDemoStore } from "@/lib/db/seed";
import { judgeOffer } from "@/lib/pricing/guard";
import { getPricingRules, saveRulesAndListPrice } from "@/lib/pricing/rules";

const BASE_LAYER = "prod_demo_base_layer"; // floor 5300, list 8900
const NOW = "2026-12-03T10:00:00.000Z";
let db: Db;

const listPrice = () =>
  (db.prepare("SELECT list_price_cents AS p FROM products WHERE id = ?").get(BASE_LAYER) as { p: number }).p;
const rules = (productionCostCents: number) => ({ productionCostCents, shippingCostCents: 0, minMarginCents: 0 });

beforeEach(() => {
  db = openDb(":memory:");
  seedDemoStore(db);
});

describe("saveRulesAndListPrice", () => {
  it("raises the floor above the old list price when the new list price follows", () => {
    saveRulesAndListPrice(BASE_LAYER, rules(10_000), 12_000, db);
    expect(listPrice()).toBe(12_000);
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: 9_999 }, db)).toBe("refused");
  });

  it("lowers both below the old floor", () => {
    saveRulesAndListPrice(BASE_LAYER, rules(2_000), 3_000, db);
    expect(listPrice()).toBe(3_000);
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: 2_000 }, db)).toBe("accepted");
  });

  it.each([
    ["going up", 10_000, 9_999],
    ["going down", 3_000, 2_999],
  ])("refuses a list price under the new floor (%s) and changes nothing", (_label, floor, price) => {
    expect(() => saveRulesAndListPrice(BASE_LAYER, rules(floor), price, db)).toThrow();
    expect(listPrice()).toBe(8_900);
    expect(getPricingRules(BASE_LAYER, db)?.productionCostCents).toBe(3_200);
  });

  it("refuses an unknown product", () => {
    expect(() => saveRulesAndListPrice("prod_nope", rules(100), 200, db)).toThrow();
  });
});

describe("rules cannot be written around the list price with plain SQL", () => {
  it("refuses an UPDATE that puts the floor above the list price", () => {
    expect(() =>
      db.prepare("UPDATE pricing_rules SET min_margin_cents = 90000 WHERE product_id = ?").run(BASE_LAYER),
    ).toThrow(/rules refused/);
  });
});

describe("broken rules cannot be stored", () => {
  it.each([
    ["fractional", "1500.5"],
    ["text", "'lots'"],
    ["negative", "-1"],
    ["NULL", "NULL"],
  ])("refuses a %s margin", (_label, value) => {
    expect(() =>
      db.prepare(`UPDATE pricing_rules SET min_margin_cents = ${value} WHERE product_id = ?`).run(BASE_LAYER),
    ).toThrow();
    expect(getPricingRules(BASE_LAYER, db)?.minMarginCents).toBe(1_500);
  });
});

describe("nothing a deal rests on can be deleted", () => {
  beforeEach(() => {
    db.prepare(
      `INSERT INTO negotiations (id, product_id, buyer_kind, channel, created_at, updated_at)
       VALUES ('neg_1', ?, 'agent', 'mcp', ?, ?)`,
    ).run(BASE_LAYER, NOW, NOW);
    db.prepare("INSERT INTO deals (id, negotiation_id, agreed_price_cents, created_at) VALUES ('deal_1', 'neg_1', 6000, ?)").run(NOW);
  });

  it.each([
    ["the deal", "DELETE FROM deals WHERE id = 'deal_1'"],
    ["its negotiation", "DELETE FROM negotiations WHERE id = 'neg_1'"],
    ["its product", `DELETE FROM products WHERE id = '${BASE_LAYER}'`],
    ["its store", "DELETE FROM stores WHERE id = 'store_demo'"],
    ["the deal, by REPLACE under a new id", "INSERT OR REPLACE INTO deals (id, negotiation_id, agreed_price_cents, created_at) VALUES ('deal_2', 'neg_1', 9000, 'x')"],
  ])("refuses to delete %s", (_label, sql) => {
    expect(() => db.prepare(sql).run()).toThrow();
    expect(db.prepare("SELECT agreed_price_cents AS p FROM deals WHERE negotiation_id = 'neg_1'").get()).toEqual({ p: 6000 });
    expect(getPricingRules(BASE_LAYER, db)).not.toBeNull();
  });
});
