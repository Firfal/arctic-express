import { describe, expect, it } from "vitest";
import { clampToFloor, computeFloorCents, judgePrice, type PricingRules } from "@/lib/pricing/floor";

const rules: PricingRules = { productionCostCents: 3200, shippingCostCents: 600, minMarginCents: 1500 };

describe("computeFloorCents", () => {
  it("is production + shipping + minimum margin", () => {
    expect(computeFloorCents(rules)).toBe(5300);
  });

  it.each([
    { ...rules, productionCostCents: -1 },
    { ...rules, shippingCostCents: 5.5 },
    { ...rules, minMarginCents: Number.NaN },
  ])("throws on a rule that is not a non-negative integer: %o", (broken) => {
    expect(() => computeFloorCents(broken)).toThrow();
  });
});

describe("judgePrice", () => {
  it("accepts a price at the floor and above", () => {
    expect(judgePrice(rules, 5300)).toBe("accepted");
    expect(judgePrice(rules, 8900)).toBe("accepted");
  });

  it("refuses one cent under the floor", () => {
    expect(judgePrice(rules, 5299)).toBe("refused");
  });

  it("answers with the verdict only, never a number or a reason", () => {
    for (const price of [0, 1, 5299, 5300, 99999]) {
      expect(["accepted", "refused"]).toContain(judgePrice(rules, price));
    }
  });

  it.each([null, undefined, "8900", 8900.5, -8900, 0, Number.NaN, Number.POSITIVE_INFINITY, { cents: 8900 }])(
    "refuses a malformed price: %o",
    (price) => {
      expect(judgePrice(rules, price)).toBe("refused");
    },
  );

  it("refuses everything when the product has no rules", () => {
    expect(judgePrice(null, 1_000_000)).toBe("refused");
  });

  it("refuses everything when the rules are broken", () => {
    expect(judgePrice({ ...rules, minMarginCents: -5000 }, 1_000_000)).toBe("refused");
  });
});

describe("clampToFloor", () => {
  it("keeps a market price above the floor", () => {
    expect(clampToFloor(rules, 7400)).toBe(7400);
  });

  it("stops at the floor when competitors are cheaper", () => {
    expect(clampToFloor(rules, 4000)).toBe(5300);
  });
});
