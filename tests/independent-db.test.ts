/**
 * Independent tests (second agent) for issue #11: the guarantees the database claims
 * in docs/CONTRACT.md ("The database is the last line of defence"), tested with raw SQL,
 * as a buggy feature module would write it.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/lib/db";
import { seedDemoStore } from "@/lib/db/seed";
import { judgeOffer } from "@/lib/pricing/guard";
import { savePricingRules } from "@/lib/pricing/rules";

const BASE_LAYER = "prod_demo_base_layer"; // floor 5300, list 8900
const BOOTS = "prod_demo_winter_boots"; // floor 10500, list 15900
const FLOOR = 5300;
const NOW = "2026-12-03T10:00:00.000Z";

let db: Db;

beforeEach(() => {
  db = openDb(":memory:");
  seedDemoStore(db);
});

function negotiation(id: string, productId = BASE_LAYER): void {
  db.prepare(
    `INSERT INTO negotiations (id, product_id, buyer_kind, channel, created_at, updated_at)
     VALUES (?, ?, 'human', 'widget', ?, ?)`,
  ).run(id, productId, NOW, NOW);
}

function deal(id: string, negotiationId: string, price: unknown, quantity: unknown = 1): void {
  db.prepare(
    "INSERT INTO deals (id, negotiation_id, agreed_price_cents, quantity, created_at) VALUES (?, ?, ?, ?, ?)",
  ).run(id, negotiationId, price, quantity, NOW);
}

function dealRow(id: string): { agreed_price_cents: unknown; quantity: unknown } | undefined {
  return db.prepare("SELECT agreed_price_cents, quantity FROM deals WHERE id = ?").get(id) as
    | { agreed_price_cents: unknown; quantity: unknown }
    | undefined;
}

function errorOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
  return "";
}

describe("a deal under the floor cannot be inserted", () => {
  it("at the floor: stored; one cent under: refused with a message that carries no number", () => {
    negotiation("neg_1");
    deal("deal_1", "neg_1", FLOOR);
    negotiation("neg_2");
    const message = errorOf(() => deal("deal_2", "neg_2", FLOOR - 1));
    expect(message).toBe("price refused");
    expect(message).not.toMatch(/\d/);
  });

  it.each([
    ["zero", 0],
    ["negative", -1],
    ["fraction under the floor", FLOOR - 0.5],
    ["NULL", null],
  ])("refuses %s", (_label, price) => {
    negotiation("neg_1");
    expect(() => deal("deal_1", "neg_1", price)).toThrow();
    expect(dealRow("deal_1")).toBeUndefined();
  });

  it("refuses a non-numeric text price (SQLite compares TEXT as greater than any number)", () => {
    negotiation("neg_1");
    expect(() => deal("deal_1", "neg_1", "abc")).toThrow();
  });

  it("stores only whole cents (refuses a fractional price above the floor)", () => {
    negotiation("neg_1");
    expect(() => deal("deal_1", "neg_1", FLOOR + 0.5)).toThrow();
  });

  it("refuses a deal on a negotiation that does not exist", () => {
    expect(() => deal("deal_1", "neg_missing", 1_000_000)).toThrow();
  });

  it("checks the floor of the negotiation's own product (boots floor 10500)", () => {
    negotiation("neg_1", BOOTS);
    expect(() => deal("deal_1", "neg_1", 10_499)).toThrow(/price refused/);
    deal("deal_2", "neg_1", 10_500);
  });

  it.each([
    ["zero", 0],
    ["negative", -2],
    ["fraction", 1.5],
    ["text", "many"],
  ])("refuses quantity %s", (_label, quantity) => {
    negotiation("neg_1");
    expect(() => deal("deal_1", "neg_1", 6000, quantity)).toThrow();
  });
});

describe("a deal's price and quantity cannot change afterwards", () => {
  beforeEach(() => {
    negotiation("neg_1");
    deal("deal_1", "neg_1", 6000, 2);
  });

  it.each([
    ["price", "UPDATE deals SET agreed_price_cents = 99999 WHERE id = 'deal_1'"],
    ["quantity", "UPDATE deals SET quantity = 50 WHERE id = 'deal_1'"],
    ["negotiation", "UPDATE deals SET negotiation_id = 'neg_x' WHERE id = 'deal_1'"],
    [
      "price through an upsert",
      "INSERT INTO deals (id, negotiation_id, agreed_price_cents, created_at) VALUES ('deal_9', 'neg_1', 7000, 'x') ON CONFLICT (negotiation_id) DO UPDATE SET agreed_price_cents = excluded.agreed_price_cents",
    ],
  ])("refuses an UPDATE of the %s", (_label, sql) => {
    expect(() => db.prepare(sql).run()).toThrow(/a deal is final/);
    expect(dealRow("deal_1")).toEqual({ agreed_price_cents: 6000, quantity: 2 });
  });

  it("refuses INSERT OR REPLACE, which swaps the deal for another price", () => {
    expect(() =>
      db
        .prepare(
          "INSERT OR REPLACE INTO deals (id, negotiation_id, agreed_price_cents, quantity, created_at) VALUES ('deal_1', 'neg_1', 9000, 5, ?)",
        )
        .run(NOW),
    ).toThrow();
    expect(dealRow("deal_1")).toEqual({ agreed_price_cents: 6000, quantity: 2 });
  });

  it("still lets checkout (#8) set the checkout and mark it paid", () => {
    db.prepare("UPDATE deals SET checkout_url = 'https://x', creem_checkout_id = 'ch_1' WHERE id = 'deal_1'").run();
    db.prepare("UPDATE deals SET status = 'paid', paid_at = ? WHERE id = 'deal_1'").run(NOW);
  });
});

describe("one deal per negotiation", () => {
  it("refuses a second deal, even at a higher price", () => {
    negotiation("neg_1");
    deal("deal_1", "neg_1", 6000);
    expect(() => deal("deal_2", "neg_1", 20_000)).toThrow(/UNIQUE/);
  });
});

describe("a list price cannot be updated below the floor", () => {
  const update = (price: unknown) =>
    db.prepare("UPDATE products SET list_price_cents = ? WHERE id = ?").run(price, BASE_LAYER);

  it("refuses one cent under with a message that carries no number, accepts the floor", () => {
    const message = errorOf(() => update(FLOOR - 1));
    expect(message).toBe("price refused");
    update(FLOOR);
  });

  it("refuses a non-numeric text list price", () => {
    expect(() => update("cheap")).toThrow();
  });

  it("refuses it through an upsert too", () => {
    expect(() =>
      db
        .prepare(
          "INSERT INTO products (id, store_id, name, list_price_cents, updated_at) VALUES (?, 'store_demo', 'x', 100, 'x') ON CONFLICT (id) DO UPDATE SET list_price_cents = excluded.list_price_cents",
        )
        .run(BASE_LAYER),
    ).toThrow(/price refused/);
  });

  it("does not let INSERT OR REPLACE on products wipe the pricing rules (the floor would disappear)", () => {
    try {
      db.prepare(
        "INSERT OR REPLACE INTO products (id, store_id, name, list_price_cents, updated_at) VALUES (?, 'store_demo', 'x', 100, 'x')",
      ).run(BASE_LAYER);
    } catch {
      // refusing is fine
    }
    const rules = db.prepare("SELECT 1 AS ok FROM pricing_rules WHERE product_id = ?").get(BASE_LAYER);
    expect(rules).toEqual({ ok: 1 });
  });

  it("GAP admitted by the builder: raising the floor above the existing list price is refused", () => {
    // List price 8900. New rules give a floor of 10000.
    expect(() =>
      savePricingRules(BASE_LAYER, { productionCostCents: 5000, shippingCostCents: 1000, minMarginCents: 4000 }, db),
    ).toThrow();
  });

  it("GAP consequence: the public list price is never one judgeOffer would refuse", () => {
    try {
      savePricingRules(BASE_LAYER, { productionCostCents: 5000, shippingCostCents: 1000, minMarginCents: 4000 }, db);
    } catch {
      // refusing is the expected fix
    }
    const { list_price_cents } = db
      .prepare("SELECT list_price_cents FROM products WHERE id = ?")
      .get(BASE_LAYER) as { list_price_cents: number };
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: list_price_cents }, db)).toBe("accepted");
  });
});

describe("a competitor price needs a source URL", () => {
  const insert = (url: unknown) =>
    db
      .prepare(
        `INSERT INTO competitor_prices (id, product_id, competitor_name, price_cents, source_url, fetched_at)
         VALUES (lower(hex(randomblob(8))), ?, 'Rival', 7900, ?, ?)`,
      )
      .run(BASE_LAYER, url, NOW);

  it("refuses NULL and empty, accepts an https URL", () => {
    expect(() => insert(null)).toThrow();
    expect(() => insert("")).toThrow();
    insert("https://rival.example/parka");
  });

  it.each([["whitespace", "   "], ["not a URL", "trust me"]])("refuses a source that is %s", (_l, url) => {
    expect(() => insert(url)).toThrow();
  });
});

describe("a checkout URL only sits on a system checkout_link message", () => {
  beforeEach(() => negotiation("neg_1"));
  const insert = (id: string, role: string, kind: string, url: string | null) =>
    db
      .prepare(
        `INSERT INTO messages (id, negotiation_id, role, kind, text, checkout_url, created_at)
         VALUES (?, 'neg_1', ?, ?, 'Pay', ?, ?)`,
      )
      .run(id, role, kind, url, NOW);

  it.each([
    ["seller text with a URL", "seller", "text", "https://pay"],
    ["buyer text with a URL", "buyer", "text", "https://pay"],
    ["seller checkout_link", "seller", "checkout_link", "https://pay"],
    ["buyer checkout_link", "buyer", "checkout_link", "https://pay"],
    ["system text with a URL", "system", "text", "https://pay"],
    ["system payment_confirmed with a URL", "system", "payment_confirmed", "https://pay"],
    ["system checkout_link without a URL", "system", "checkout_link", null],
    ["seller payment_confirmed", "seller", "payment_confirmed", null],
  ])("refuses %s", (_label, role, kind, url) => {
    expect(() => insert("m1", role, kind, url)).toThrow();
  });

  it("accepts a system checkout_link with a URL", () => {
    insert("m1", "system", "checkout_link", "https://test.creem.io/checkout/x");
  });

  it("refuses a system checkout_link whose URL is empty", () => {
    expect(() => insert("m1", "system", "checkout_link", "")).toThrow();
  });
});
