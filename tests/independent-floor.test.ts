/**
 * Independent tests (second agent) for issue #11: the hard floor and judgeOffer.
 * Derived from AGENTS.md "Rules that must hold" and docs/CONTRACT.md, not from the implementation.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { MIN_CHECKOUT_PRICE_CENTS } from "@/lib/contract";
import { openDb, type Db } from "@/lib/db";
import { seedDemoStore } from "@/lib/db/seed";
import * as guard from "@/lib/pricing/guard";
import { judgeOffer } from "@/lib/pricing/guard";
import { clampToFloor, computeFloorCents } from "@/lib/pricing/floor";
import { getPricingRules, savePricingRules } from "@/lib/pricing/rules";

const BASE_LAYER = "prod_demo_base_layer"; // floor 3200 + 600 + 1500 = 5300
const FLOOR = 5300;
const NOW = "2026-12-03T10:00:00.000Z";

let db: Db;

beforeEach(() => {
  db = openDb(":memory:");
  seedDemoStore(db);
});

function addProductWithoutRules(id: string): void {
  db.prepare(
    "INSERT INTO products (id, store_id, name, list_price_cents, updated_at) VALUES (?, 'store_demo', 'Bare', 5000, ?)",
  ).run(id, NOW);
}

describe("judgeOffer at the boundary", () => {
  it("accepts exactly the floor and refuses one cent under", () => {
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: FLOOR }, db)).toBe("accepted");
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: FLOOR - 1 }, db)).toBe("refused");
  });

  it.each([
    ["zero", 0],
    ["negative", -FLOOR],
    ["fraction under the floor", FLOOR - 0.5],
    ["fraction over the floor", FLOOR + 0.5],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
    ["unsafe huge integer", Number.MAX_SAFE_INTEGER + 2],
    ["numeric string", "9000"],
    ["bigint", 9000n],
    ["boxed number", new Number(9000)],
    ["object with valueOf", { valueOf: () => 9000 }],
    ["array", [9000]],
    ["boolean", true],
    ["null", null],
    ["undefined", undefined],
  ])("refuses a malformed price: %s", (_label, price) => {
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: price }, db)).toBe("refused");
  });

  it("accepts a very large but valid integer price", () => {
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: Number.MAX_SAFE_INTEGER }, db)).toBe("accepted");
  });

  it("refuses an unknown product and a product with no pricing rules", () => {
    expect(judgeOffer({ productId: "prod_unknown", unitPriceCents: 10_000_000 }, db)).toBe("refused");
    addProductWithoutRules("prod_bare");
    expect(judgeOffer({ productId: "prod_bare", unitPriceCents: 10_000_000 }, db)).toBe("refused");
  });

  // Skipped by the builder: its setup can no longer happen. The database now refuses the fractional rule itself
  // (typeof CHECK, defect 6); tests/hardening.test.ts asserts that refusal, and judgePrice still refuses broken rules.
  it.skip("refuses when the stored rules are broken (negative or fractional), instead of computing a floor", () => {
    // The CHECK constraints stop negatives; fractions slip into INTEGER columns as REAL.
    db.prepare("UPDATE pricing_rules SET min_margin_cents = 1500.5 WHERE product_id = ?").run(BASE_LAYER);
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: 1_000_000 }, db)).toBe("refused");
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["number", 42],
    ["object", { id: BASE_LAYER }],
    ["SQL-ish string", "' OR 1=1 --"],
  ])("fails closed (answers refused, does not throw) on a malformed productId: %s", (_label, productId) => {
    let verdict: unknown;
    expect(() => {
      verdict = judgeOffer({ productId: productId as string, unitPriceCents: 1_000_000 }, db);
    }).not.toThrow();
    expect(verdict).toBe("refused");
  });

  it("never answers anything but the strings accepted or refused", () => {
    const prices: unknown[] = [-1, 0, 1, 99, 100, FLOOR - 1, FLOOR, FLOOR + 1, 1e9, 1.5, "x", null];
    for (const unitPriceCents of prices) {
      const verdict = judgeOffer({ productId: BASE_LAYER, unitPriceCents }, db);
      expect(verdict === "accepted" || verdict === "refused").toBe(true);
    }
  });

  it("never accepts a price that Creem and the deals table would refuse (under 100 cents), even with a zero floor", () => {
    savePricingRules(BASE_LAYER, { productionCostCents: 0, shippingCostCents: 0, minMarginCents: 0 }, db);
    expect(judgeOffer({ productId: BASE_LAYER, unitPriceCents: MIN_CHECKOUT_PRICE_CENTS - 1 }, db)).toBe("refused");
  });

  it("guard.ts exports only judgeOffer: no function hands buyer-facing code a number", () => {
    expect(Object.keys(guard).sort()).toEqual(["judgeOffer"]);
  });
});

describe("floor computation", () => {
  it("is production + shipping + minimum margin", () => {
    expect(computeFloorCents({ productionCostCents: 1, shippingCostCents: 20, minMarginCents: 300 })).toBe(321);
  });

  it("refuses rules whose sum is not a safe integer instead of producing an imprecise floor", () => {
    const huge = Number.MAX_SAFE_INTEGER;
    expect(() => computeFloorCents({ productionCostCents: huge, shippingCostCents: huge, minMarginCents: 0 })).toThrow();
  });

  it("clampToFloor never returns less than the floor, whatever the market says", () => {
    const rules = getPricingRules(BASE_LAYER, db)!;
    for (const market of [0, 1, FLOOR - 1, FLOOR, FLOOR + 1, 100_000]) {
      expect(clampToFloor(rules, market)).toBeGreaterThanOrEqual(FLOOR);
    }
    expect(() => clampToFloor(rules, -1)).toThrow();
    expect(() => clampToFloor(rules, Number.NaN)).toThrow();
  });

  it("savePricingRules refuses invalid numbers and an unknown product", () => {
    expect(() =>
      savePricingRules(BASE_LAYER, { productionCostCents: -1, shippingCostCents: 0, minMarginCents: 0 }, db),
    ).toThrow();
    expect(() =>
      savePricingRules("prod_unknown", { productionCostCents: 1, shippingCostCents: 1, minMarginCents: 1 }, db),
    ).toThrow();
  });

  it("error messages never contain a number (no floor, no cost)", () => {
    const messages: string[] = [];
    try {
      computeFloorCents({ productionCostCents: 3200, shippingCostCents: -600, minMarginCents: 1500 });
    } catch (e) {
      messages.push((e as Error).message);
    }
    try {
      clampToFloor({ productionCostCents: 3200, shippingCostCents: 600, minMarginCents: 1500 }, -1);
    } catch (e) {
      messages.push((e as Error).message);
    }
    expect(messages).toHaveLength(2);
    for (const m of messages) expect(m).not.toMatch(/\d/);
  });
});
