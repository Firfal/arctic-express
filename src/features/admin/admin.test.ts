import { beforeEach, describe, expect, it } from "vitest";
import type { UpdateAdminProductRequest } from "@/lib/admin-contract";
import { openDb, type Db } from "@/lib/db";
import { getProduct } from "@/lib/db/products";
import { DEMO_PRODUCTS, seedDemoStore } from "@/lib/db/seed";
import { computeFloorCents } from "@/lib/pricing/floor";
import { getPricingRules } from "@/lib/pricing/rules";
import { AdminError, listAdminProducts, parseUpdateRequest, updateAdminProduct } from "./index";
import {
  centsToEuroInput,
  formatEuro,
  marginAtListPriceCents,
  marginPercent,
  parseEuroToCents,
  previewFloorCents,
} from "./money";

const BASE_LAYER = "prod_demo_base_layer"; // 3200 + 600 + 1500 = floor 5300, list 8900

let db: Db;

beforeEach(() => {
  db = openDb(":memory:");
  seedDemoStore(db);
});

function request(overrides: Record<string, unknown> = {}, listPriceCents: unknown = 8900): UpdateAdminProductRequest {
  return {
    rules: { productionCostCents: 3200, shippingCostCents: 600, minMarginCents: 1500, ...overrides },
    listPriceCents,
  } as UpdateAdminProductRequest;
}

async function refusal(run: () => Promise<unknown>): Promise<AdminError> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(AdminError);
    return error as AdminError;
  }
  throw new Error("Expected a refusal.");
}

describe("listAdminProducts", () => {
  it("returns every product with its rules and the floor from computeFloorCents", async () => {
    const rows = await listAdminProducts(db);
    expect(rows).toHaveLength(DEMO_PRODUCTS.length);
    for (const row of rows) {
      expect(row.rules).not.toBeNull();
      expect(row.floorCents).toBe(computeFloorCents(row.rules!));
    }
    expect(rows.find((row) => row.product.id === BASE_LAYER)?.floorCents).toBe(5300);
  });

  it("returns null rules and a null floor for a product without rules", async () => {
    db.prepare(
      `INSERT INTO products (id, store_id, name, description, list_price_cents, currency, updated_at)
       VALUES ('prod_bare', 'store_demo', 'Bare', '', 1000, 'EUR', '2026-12-03T10:00:00.000Z')`,
    ).run();
    const bare = (await listAdminProducts(db)).find((row) => row.product.id === "prod_bare");
    expect(bare).toMatchObject({ rules: null, floorCents: null });
  });
});

describe("updateAdminProduct", () => {
  it("saves rules and list price together and returns the new floor", async () => {
    const row = await updateAdminProduct(BASE_LAYER, request({ minMarginCents: 2000 }, 9500), db);
    expect(row.floorCents).toBe(5800);
    expect(row.product.listPriceCents).toBe(9500);
    expect(getPricingRules(BASE_LAYER, db)?.minMarginCents).toBe(2000);
    expect(getProduct(BASE_LAYER, db)?.listPriceCents).toBe(9500);
  });

  it("can raise the floor above the old list price when the list price moves with it", async () => {
    const row = await updateAdminProduct(BASE_LAYER, request({ productionCostCents: 9000 }, 12000), db);
    expect(row.floorCents).toBe(11100);
    expect(row.product.listPriceCents).toBe(12000);
  });

  it("accepts a list price exactly equal to the floor", async () => {
    const row = await updateAdminProduct(BASE_LAYER, request({}, 5300), db);
    expect(row.floorCents).toBe(5300);
    expect(row.product.listPriceCents).toBe(5300);
  });

  it("refuses a list price one cent below the floor and changes nothing", async () => {
    const error = await refusal(() => updateAdminProduct(BASE_LAYER, request({}, 5299), db));
    expect(error.status).toBe(400);
    expect(error.code).toBe("bad_request");
    expect(error.message).toContain("below the floor");
    expect(getProduct(BASE_LAYER, db)?.listPriceCents).toBe(8900);
  });

  it("refuses a raised cost that puts the floor above the list price and keeps the old rules", async () => {
    const error = await refusal(() => updateAdminProduct(BASE_LAYER, request({ minMarginCents: 9000 }), db));
    expect(error.status).toBe(400);
    expect(getPricingRules(BASE_LAYER, db)?.minMarginCents).toBe(1500);
  });

  it.each([
    ["a decimal cost", request({ productionCostCents: 32.5 })],
    ["a decimal list price", request({}, 8900.5)],
    ["a string", request({ shippingCostCents: "600" })],
    ["NaN", request({ minMarginCents: Number.NaN })],
    ["a missing field", request({ minMarginCents: undefined })],
  ])("refuses %s", async (_label, input) => {
    const error = await refusal(() => updateAdminProduct(BASE_LAYER, input, db));
    expect(error.status).toBe(400);
    expect(error.code).toBe("bad_request");
  });

  it.each([
    ["a negative cost", request({ shippingCostCents: -1 })],
    ["a negative list price", request({}, -8900)],
  ])("refuses %s", async (_label, input) => {
    const error = await refusal(() => updateAdminProduct(BASE_LAYER, input, db));
    expect(error.status).toBe(400);
  });

  it("refuses a list price under 1.00 even when the floor is lower", async () => {
    const zero = request({ productionCostCents: 0, shippingCostCents: 0, minMarginCents: 0 }, 99);
    const error = await refusal(() => updateAdminProduct(BASE_LAYER, zero, db));
    expect(error.status).toBe(400);
    expect(error.message).toContain("at least");
  });

  it("answers not_found for an unknown product", async () => {
    const error = await refusal(() => updateAdminProduct("prod_nope", request(), db));
    expect(error.status).toBe(404);
    expect(error.code).toBe("not_found");
  });

  it("parseUpdateRequest refuses a body that is not an object or has no rules", () => {
    expect(() => parseUpdateRequest(null)).toThrow(AdminError);
    expect(() => parseUpdateRequest("x")).toThrow(AdminError);
    expect(() => parseUpdateRequest({ listPriceCents: 8900 })).toThrow(AdminError);
  });
});

describe("parseEuroToCents", () => {
  it.each([
    ["12", 1200],
    ["12.5", 1250],
    ["12,50", 1250],
    ["12.50", 1250],
    ["0", 0],
    ["0,05", 5],
    [" 89.00 ", 8900],
    ["19.99", 1999],
    ["1234567.89", 123456789],
  ])("reads %j as %i cents", (text, cents) => {
    expect(parseEuroToCents(text)).toBe(cents);
  });

  it.each(["12.345", "abc", "", " ", "-5", "12.", ".5", "1e3", "12,5,0", "1 200", "€12", "12.5x", "12345678"])(
    "rejects %j",
    (text) => {
      expect(parseEuroToCents(text)).toBeNull();
    },
  );

  it("round-trips with centsToEuroInput", () => {
    for (const cents of [0, 5, 99, 100, 1250, 8900, 123456789]) {
      expect(parseEuroToCents(centsToEuroInput(cents))).toBe(cents);
    }
  });
});

describe("what the dashboard shows", () => {
  it("shows the same floor as computeFloorCents", () => {
    const cases = [
      ...DEMO_PRODUCTS.map((p) => ({
        productionCostCents: p.productionCostCents,
        shippingCostCents: p.shippingCostCents,
        minMarginCents: p.minMarginCents,
      })),
      { productionCostCents: 0, shippingCostCents: 0, minMarginCents: 0 },
      { productionCostCents: 1, shippingCostCents: 2, minMarginCents: 3 },
      { productionCostCents: 999999999, shippingCostCents: 999999999, minMarginCents: 999999999 },
    ];
    for (const rules of cases) expect(previewFloorCents(rules)).toBe(computeFloorCents(rules));
  });

  it("computes the margin at list price in cents and whole percent", () => {
    expect(marginAtListPriceCents(8900, 3200, 600)).toBe(5100);
    expect(marginPercent(5100, 8900)).toBe(57);
    expect(marginPercent(-100, 1000)).toBe(-10);
    expect(marginPercent(100, 0)).toBeNull();
  });

  it("formats cents as euros", () => {
    expect(formatEuro(5300)).toBe("€53.00");
    expect(formatEuro(1234550)).toBe("€12,345.50");
    expect(formatEuro(5)).toBe("€0.05");
  });
});
