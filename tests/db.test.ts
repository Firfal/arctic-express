import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "@/lib/db";
import { listProducts } from "@/lib/db/products";
import { DEMO_PRODUCTS, seedDemoStore } from "@/lib/db/seed";
import { judgeOffer } from "@/lib/pricing/guard";
import { getPricingRules, savePricingRules } from "@/lib/pricing/rules";

const BASE_LAYER = "prod_demo_base_layer"; // floor 5300, list 8900
const NOW = "2026-12-03T10:00:00.000Z";

let db: Db;

function startNegotiation(id: string, productId = BASE_LAYER): void {
  db.prepare(
    `INSERT INTO negotiations (id, product_id, buyer_kind, channel, created_at, updated_at)
     VALUES (?, ?, 'agent', 'mcp', ?, ?)`,
  ).run(id, productId, NOW, NOW);
}

function insertDeal(id: string, negotiationId: string, agreedPriceCents: number): void {
  db.prepare("INSERT INTO deals (id, negotiation_id, agreed_price_cents, created_at) VALUES (?, ?, ?, ?)").run(
    id,
    negotiationId,
    agreedPriceCents,
    NOW,
  );
}

beforeEach(() => {
  db = openDb(":memory:");
  seedDemoStore(db);
});

describe("seed", () => {
  it("creates the 3 demo products, each with rules and a list price above its floor", () => {
    expect(listProducts(db)).toHaveLength(3);
    for (const p of DEMO_PRODUCTS) {
      expect(getPricingRules(p.id, db)).not.toBeNull();
      expect(judgeOffer({ productId: p.id, unitPriceCents: p.listPriceCents }, db)).toBe("accepted");
    }
  });

  it("can run twice without duplicating or overwriting", () => {
    db.prepare("UPDATE products SET list_price_cents = 9900 WHERE id = ?").run(BASE_LAYER);
    seedDemoStore(db);
    const products = listProducts(db);
    expect(products).toHaveLength(3);
    expect(products.find((p) => p.id === BASE_LAYER)?.listPriceCents).toBe(9900);
  });
});

describe("public catalog", () => {
  it("exposes no cost, margin or floor", () => {
    const json = JSON.stringify(listProducts(db)).toLowerCase();
    for (const word of ["cost", "margin", "floor"]) expect(json).not.toContain(word);
  });
});

describe("judgeOffer", () => {
  it("accepts at the floor, refuses one cent under", () => {
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: 5300 }, db)).toBe("accepted");
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: 5299 }, db)).toBe("refused");
  });

  it("refuses an unknown product and a product without rules", () => {
    expect(judgeOffer({ productId: "prod_nope", unitPriceCents: 999_999 }, db)).toBe("refused");
    db.prepare("DELETE FROM pricing_rules WHERE product_id = ?").run(BASE_LAYER);
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: 999_999 }, db)).toBe("refused");
  });

  it("follows the rules the merchant saves", () => {
    savePricingRules(BASE_LAYER, { productionCostCents: 3200, shippingCostCents: 600, minMarginCents: 3000 }, db);
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: 6799 }, db)).toBe("refused");
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: 6800 }, db)).toBe("accepted");
  });
});

describe("the database holds the rules even if the code above forgets", () => {
  it("stores a deal at the floor", () => {
    startNegotiation("neg_1");
    insertDeal("deal_1", "neg_1", 5300);
    expect(db.prepare("SELECT status FROM deals WHERE id = 'deal_1'").get()).toEqual({ status: "pending" });
  });

  it("refuses a deal under the floor, without saying where the floor is", () => {
    startNegotiation("neg_1");
    expect(() => insertDeal("deal_1", "neg_1", 5299)).toThrow(/^price refused$/);
  });

  it("refuses a deal on a product that has no rules", () => {
    db.prepare("DELETE FROM pricing_rules WHERE product_id = ?").run(BASE_LAYER);
    startNegotiation("neg_1");
    expect(() => insertDeal("deal_1", "neg_1", 999_999)).toThrow(/price refused/);
  });

  it("refuses to change the price of a deal afterwards", () => {
    startNegotiation("neg_1");
    insertDeal("deal_1", "neg_1", 6000);
    expect(() => db.prepare("UPDATE deals SET agreed_price_cents = 100 WHERE id = 'deal_1'").run()).toThrow(
      /a deal is final/,
    );
    // Marking it paid is still allowed.
    db.prepare("UPDATE deals SET status = 'paid', paid_at = ? WHERE id = 'deal_1' AND status = 'pending'").run(NOW);
  });

  it("allows one deal per negotiation", () => {
    startNegotiation("neg_1");
    insertDeal("deal_1", "neg_1", 6000);
    expect(() => insertDeal("deal_2", "neg_1", 6000)).toThrow(/UNIQUE/);
  });

  it("refuses a list price under the floor, accepts one at the floor", () => {
    const update = db.prepare("UPDATE products SET list_price_cents = ? WHERE id = ?");
    expect(() => update.run(5299, BASE_LAYER)).toThrow(/price refused/);
    update.run(5300, BASE_LAYER);
  });

  it("refuses a competitor price without a source", () => {
    expect(() =>
      db
        .prepare(
          `INSERT INTO competitor_prices (id, product_id, competitor_name, price_cents, source_url, fetched_at)
           VALUES ('cp_1', ?, 'Rival', 7900, '', ?)`,
        )
        .run(BASE_LAYER, NOW),
    ).toThrow(/CHECK/);
  });

  it("refuses a payment link outside a server-written checkout_link message", () => {
    startNegotiation("neg_1");
    const insert = db.prepare(
      `INSERT INTO messages (id, negotiation_id, role, kind, text, checkout_url, created_at)
       VALUES (?, 'neg_1', ?, ?, 'Pay here', ?, ?)`,
    );
    expect(() => insert.run("msg_1", "seller", "text", "https://creem.io/checkout/x", NOW)).toThrow(/CHECK/);
    expect(() => insert.run("msg_2", "seller", "checkout_link", "https://creem.io/checkout/x", NOW)).toThrow(/CHECK/);
    insert.run("msg_3", "system", "checkout_link", "https://creem.io/checkout/x", NOW);
  });

  it("stores a retried buyer message once", () => {
    startNegotiation("neg_1");
    const insert = db.prepare(
      `INSERT INTO messages (id, negotiation_id, role, text, client_message_id, created_at)
       VALUES (?, 'neg_1', 'buyer', 'Hello', 'client-1', ?)`,
    );
    insert.run("msg_1", NOW);
    expect(() => insert.run("msg_2", NOW)).toThrow(/UNIQUE/);
  });
});
