/**
 * The admin routes over a temporary database file: status codes and the
 * `ApiError` shape of the contract.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ListAdminProductsResponse, UpdateAdminProductResponse } from "@/lib/admin-contract";
import type { ApiError } from "@/lib/contract";
import { getDb } from "@/lib/db";
import { seedDemoStore } from "@/lib/db/seed";

const BASE_LAYER = "prod_demo_base_layer"; // floor 5300, list 8900
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arctic-admin-"));
  process.env.DATABASE_PATH = join(dir, "test.db");
  delete (globalThis as { __arcticDb?: unknown }).__arcticDb;
  seedDemoStore(getDb());
});

afterAll(() => {
  getDb().close();
  delete (globalThis as { __arcticDb?: unknown }).__arcticDb;
  delete process.env.DATABASE_PATH;
  rmSync(dir, { recursive: true, force: true });
});

async function put(productId: string, body: string): Promise<Response> {
  const { PUT } = await import("@/app/api/admin/products/[productId]/route");
  const request = new Request(`http://localhost/api/admin/products/${productId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body,
  });
  return PUT(request, { params: Promise.resolve({ productId }) });
}

const valid = (listPriceCents: number) =>
  JSON.stringify({
    rules: { productionCostCents: 3200, shippingCostCents: 600, minMarginCents: 1500 },
    listPriceCents,
  });

describe("GET /api/admin/products", () => {
  it("lists products with rules and floor, without CORS headers", async () => {
    const { GET } = await import("@/app/api/admin/products/route");
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const body = (await response.json()) as ListAdminProductsResponse;
    expect(body.products).toHaveLength(3);
    expect(body.products.find((row) => row.product.id === BASE_LAYER)?.floorCents).toBe(5300);
  });
});

describe("PUT /api/admin/products/[productId]", () => {
  it("saves a valid update", async () => {
    const response = await put(BASE_LAYER, valid(9200));
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const body = (await response.json()) as UpdateAdminProductResponse;
    expect(body.product.product.listPriceCents).toBe(9200);
    expect(body.product.floorCents).toBe(5300);
  });

  it("answers 400 bad_request below the floor", async () => {
    const response = await put(BASE_LAYER, valid(5299));
    expect(response.status).toBe(400);
    const body = (await response.json()) as ApiError;
    expect(body.error.code).toBe("bad_request");
    expect(body.error.message).toContain("below the floor");
  });

  it("answers 400 for a body that is not JSON", async () => {
    const response = await put(BASE_LAYER, "not json");
    expect(response.status).toBe(400);
    expect(((await response.json()) as ApiError).error.code).toBe("bad_request");
  });

  it("answers 404 not_found for an unknown product", async () => {
    const response = await put("prod_nope", valid(9200));
    expect(response.status).toBe(404);
    expect(((await response.json()) as ApiError).error.code).toBe("not_found");
  });
});
