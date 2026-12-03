/**
 * Independent full-stack attack tests (third agent, after PR #44).
 *
 * Each test states the behaviour the product promises. Each one is a defect found
 * while attacking a local server, reproduced here with no model at all (route
 * handlers and the pure policy over a temporary DB). The two admin tests pass
 * since the merchant login (`src/proxy.ts`); the two Duo tests still fail (#47).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { seedDemoStore } from "@/lib/db/seed";
import { checkPrice, DEFAULT_POLICY, grantConcession, newProductGuard, newState } from "@/features/negotiation/policy";

const SANTA = "prod_demo_down_parka"; // list 12000, floor 5400 + 900 + 1600 = 7900
const SANTA_RULES = { productionCostCents: 5400, shippingCostCents: 900, minMarginCents: 1600 };
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arctic-fullstack-attacks-"));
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

async function adminPut(productId: string, body: unknown): Promise<Response> {
  const { PUT } = await import("@/app/api/admin/products/[productId]/route");
  return PUT(
    new Request(`http://localhost/api/admin/products/${productId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ productId }) },
  );
}

async function storeAsset(...asset: string[]): Promise<string> {
  const { GET } = await import("@/app/store/[[...asset]]/route");
  const res = await GET(new Request(`http://localhost/store/${asset.join("/")}`), {
    params: Promise.resolve({ asset }),
  });
  expect(res.status).toBe(200);
  return res.text();
}

/** The Duo price the store prints for the suit, in cents, read from the served catalogue. */
async function storeDuoCents(): Promise<number> {
  const catalogue = await storeAsset("assets", "catalogue.js");
  const match = /"santa-suit\.red\.duo"\s*:\s*\{[^}]*"price"\s*:\s*"?([\d.]+)"?/.exec(catalogue);
  expect(match).not.toBeNull();
  return Math.round(Number(match![1]) * 100);
}

beforeEach(async () => {
  expect((await adminPut(SANTA, { rules: SANTA_RULES, listPriceCents: 12000 })).status).toBe(200);
});

/**
 * The login lives in `src/proxy.ts` (Next.js runs it before the route handler), so an
 * anonymous HTTP request is: proxy first, handler only if the proxy lets it through.
 * `beforeEach` above calls the handler directly: that is the merchant's own set-up.
 */
async function anonymousHttp(request: Request, handler: (request: Request) => Promise<Response>): Promise<Response> {
  const { proxy } = await import("@/proxy");
  return proxy(new NextRequest(request)) ?? handler(request);
}

describe("admin routes refuse an anonymous caller (floor leak and floor rewrite)", () => {
  beforeEach(() => {
    process.env.ADMIN_PASSWORD = "test-only-password";
  });
  afterEach(() => {
    delete process.env.ADMIN_PASSWORD;
  });

  it("DEFECT: GET /api/admin/products answers an anonymous request with every cost and floor", async () => {
    const { GET } = await import("@/app/api/admin/products/route");
    const res = await anonymousHttp(new Request("http://localhost/api/admin/products"), async () => GET());
    const body = await res.text();
    // Promise 2: the floor, costs and margin never leak. Before the login: 200 with floorCents 7900 for the suit.
    expect(res.status === 401 || res.status === 403 || !body.includes('"floorCents":7900')).toBe(true);
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toBe('Basic realm="Merchant"');
  });

  it("DEFECT: PUT /api/admin/products/:id from an anonymous request sets the suit to EUR 1 with a EUR 1 floor", async () => {
    const { PUT } = await import("@/app/api/admin/products/[productId]/route");
    const res = await anonymousHttp(
      new Request(`http://localhost/api/admin/products/${SANTA}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rules: { productionCostCents: 0, shippingCostCents: 0, minMarginCents: 100 },
          listPriceCents: 100,
        }),
      }),
      (request) => PUT(request, { params: Promise.resolve({ productId: SANTA }) }),
    );
    // Promise 1: no buyer can produce a deal under the merchant's floor. Before the login: 200, and the
    // next buyer got the suit at its new list price, EUR 1, with a Creem checkout at 100 cents.
    expect([401, 403]).toContain(res.status);
  });
});

describe("store (PR #44) prints a Duo price the negotiation cannot honour", () => {
  // Expected failure, not fixed here: the store's Duo price belongs to issue #47.
  it.fails("DEFECT: the Duo advertised on the store (EUR 204 for two) is refused by the negotiation, even after a concession", async () => {
    const duoTotal = await storeDuoCents();
    expect(duoTotal).toBe(20400);
    const unit = duoTotal / 2; // 10200, above the floor, so only the pacing grid refuses it
    const state = newState(12000);
    grantConcession(state, "bundle");
    const verdict = checkPrice(state, DEFAULT_POLICY, newProductGuard(12000), Date.now(), unit, 2, () => "accepted");
    // Live: buyer quoted the page's Duo price; the seller answered "€115.00 per suit, so €230.00 for both".
    expect(verdict).toBe("accepted");
  });

  // Expected failure, not fixed here: the store's Duo price belongs to issue #47.
  it.fails("DEFECT: once the list price drops (daily pricing or admin) the store prints a Duo unit price under the floor", async () => {
    // A legal list price: above the floor 7900.
    expect((await adminPut(SANTA, { rules: SANTA_RULES, listPriceCents: 9000 })).status).toBe(200);
    const duoTotal = await storeDuoCents(); // round(9000 x 1.7) = 15300, i.e. 7650 per suit
    // The page publishes, per unit, a price the floor forbids (and hints where the floor is).
    expect(duoTotal / 2).toBeGreaterThanOrEqual(7900);
  });
});
