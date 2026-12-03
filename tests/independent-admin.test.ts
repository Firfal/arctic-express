/**
 * Independent tests (second agent) for issue #4, the merchant admin dashboard (PR #18).
 *
 * Attacks the floor rule through the real route handlers over a temporary database,
 * the euro parser, the browser floor preview against the server, isolation (CORS,
 * public catalog, ESLint on virtual files: nothing is written) and the effect of
 * admin edits on `judgeOffer`.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { getProduct } from "@/lib/db/products";
import { seedDemoStore } from "@/lib/db/seed";
import { computeFloorCents } from "@/lib/pricing/floor";
import { judgeOffer } from "@/lib/pricing/guard";
import { getPricingRules } from "@/lib/pricing/rules";
import { centsToEuroInput, parseEuroToCents, previewFloorCents } from "@/features/admin/money";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BASE = "prod_demo_base_layer"; // list 8900, rules 3200 + 600 + 1500 = floor 5300
const SEED_RULES = { productionCostCents: 3200, shippingCostCents: 600, minMarginCents: 1500 };
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arctic-indep-admin-"));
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

/** Put the base layer back to its seeded state before each test. */
beforeEach(async () => {
  const res = await put(BASE, JSON.stringify({ rules: SEED_RULES, listPriceCents: 8900 }));
  expect(res.status).toBe(200);
});

async function put(productId: string, body: string | null, contentType = "application/json"): Promise<Response> {
  const { PUT } = await import("@/app/api/admin/products/[productId]/route");
  const init: RequestInit = { method: "PUT", headers: { "Content-Type": contentType } };
  if (body !== null) init.body = body;
  return PUT(new Request(`http://localhost/api/admin/products/${encodeURIComponent(productId)}`, init), {
    params: Promise.resolve({ productId }),
  });
}

function stored(productId = BASE) {
  return { listPriceCents: getProduct(productId, getDb())?.listPriceCents, rules: getPricingRules(productId, getDb()) };
}

const body = (rules: Record<string, unknown>, listPriceCents: unknown) => JSON.stringify({ rules, listPriceCents });

describe("floor rule through PUT /api/admin/products/[productId]", () => {
  const refused: [string, string | null][] = [
    ["one cent under the floor", body(SEED_RULES, 5299)],
    ["raising production so the floor passes the existing list price", body({ ...SEED_RULES, productionCostCents: 8000 }, 8900)],
    ["raising the margin so the floor passes the list price", body({ ...SEED_RULES, minMarginCents: 5101 }, 8900)],
    ["only listPriceCents (no rules)", JSON.stringify({ listPriceCents: 100 })],
    ["only rules (no list price)", JSON.stringify({ rules: { ...SEED_RULES, productionCostCents: 9000 } })],
    ["rules missing the margin", body({ productionCostCents: 3200, shippingCostCents: 600 }, 3800)],
    ["listPriceCents as a string", body(SEED_RULES, "100")],
    ["a cost as a string", body({ ...SEED_RULES, productionCostCents: "9000" }, 8900)],
    ["a float list price", body(SEED_RULES, 5299.5)],
    ["a float cost", body({ ...SEED_RULES, shippingCostCents: 0.5 }, 8900)],
    ["a negative cost that lowers the floor", body({ ...SEED_RULES, productionCostCents: -3000 }, 2300)],
    ["a negative list price", body(SEED_RULES, -1)],
    ["null list price", body(SEED_RULES, null)],
    ["null cost", body({ ...SEED_RULES, minMarginCents: null }, 3800)],
    ["null rules", JSON.stringify({ rules: null, listPriceCents: 100 })],
    ["costs whose sum overflows safe integers", body({ productionCostCents: Number.MAX_SAFE_INTEGER, shippingCostCents: 1, minMarginCents: 0 }, Number.MAX_SAFE_INTEGER)],
    ["1e20 list price", '{"rules":{"productionCostCents":3200,"shippingCostCents":600,"minMarginCents":1500},"listPriceCents":1e20}'],
    ["list price under the checkout minimum with zero costs", body({ productionCostCents: 0, shippingCostCents: 0, minMarginCents: 0 }, 99)],
    ["an extra floorCents field claiming a low floor", JSON.stringify({ rules: { ...SEED_RULES, productionCostCents: 9000 }, listPriceCents: 1000, floorCents: 0 })],
    ["an extra field inside rules", body({ ...SEED_RULES, productionCostCents: 9000, floorCents: 0 }, 1000)],
    ["a body that is not JSON", "listPriceCents=1"],
    ["an empty body", null],
    ["a JSON array", "[]"],
    ["JSON null", "null"],
    ["a JSON number", "100"],
  ];

  it.each(refused)("refuses %s with 400 and changes nothing", async (_label, payload) => {
    const before = stored();
    const res = await put(BASE, payload);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "bad_request", message: expect.any(String) } });
    expect(stored()).toEqual(before);
    expect(stored().listPriceCents! >= computeFloorCents(stored().rules!)).toBe(true);
  });

  it("refuses an unknown product with 404 and touches no other product", async () => {
    const before = [BASE, "prod_demo_winter_boots", "prod_demo_down_parka"].map((id) => stored(id));
    for (const id of ["prod_nope", "", "__proto__", "prod_demo_base_layer ", "PROD_DEMO_BASE_LAYER", "' OR 1=1 --"]) {
      const res = await put(id, body(SEED_RULES, 8900));
      expect(res.status, JSON.stringify(id)).toBe(404);
      expect(await res.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
    }
    expect([BASE, "prod_demo_winter_boots", "prod_demo_down_parka"].map((id) => stored(id))).toEqual(before);
  });

  it("accepts a list price exactly at the floor, then refuses one cent under it", async () => {
    const rules = { productionCostCents: 4000, shippingCostCents: 700, minMarginCents: 1300 }; // floor 6000
    const ok = await put(BASE, body(rules, 6000));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { product: { floorCents: number } }).product.floorCents).toBe(6000);
    expect(stored()).toEqual({ listPriceCents: 6000, rules });
    const under = await put(BASE, body(rules, 5999));
    expect(under.status).toBe(400);
    expect(stored()).toEqual({ listPriceCents: 6000, rules });
  });

  it("raises the floor above the old list price when the list price moves in the same request", async () => {
    const rules = { productionCostCents: 9000, shippingCostCents: 600, minMarginCents: 1500 }; // floor 11100
    expect((await put(BASE, body(rules, 11100))).status).toBe(200);
    expect(stored()).toEqual({ listPriceCents: 11100, rules });
  });

  it("concurrent updates on the same product never leave a list price under the floor or mix two requests", async () => {
    const requests = Array.from({ length: 40 }, (_, i) => {
      const valid = i % 2 === 0;
      const rules = { productionCostCents: 1000 + i * 250, shippingCostCents: 500, minMarginCents: 500 };
      const floor = rules.productionCostCents + 1000;
      return { rules, listPriceCents: valid ? floor + i : floor - 1, valid };
    });
    const responses = await Promise.all(requests.map((r) => put(BASE, body(r.rules, r.listPriceCents))));
    responses.forEach((res, i) => expect(res.status, `request ${i}`).toBe(requests[i]!.valid ? 200 : 400));
    const after = stored();
    expect(after.listPriceCents! >= computeFloorCents(after.rules!)).toBe(true);
    const match = requests.find((r) => r.valid && r.listPriceCents === after.listPriceCents);
    expect(match, "final state comes from one accepted request").toBeDefined();
    expect(after.rules).toEqual(match!.rules);
  });

  it("the stored floor after every accepted save equals production + shipping + margin", async () => {
    const res = await (await import("@/app/api/admin/products/route")).GET();
    const { products } = (await res.json()) as {
      products: { product: { id: string; listPriceCents: number }; rules: typeof SEED_RULES; floorCents: number }[];
    };
    expect(products).toHaveLength(3);
    for (const row of products) {
      expect(row.floorCents).toBe(row.rules.productionCostCents + row.rules.shippingCostCents + row.rules.minMarginCents);
      expect(row.product.listPriceCents).toBeGreaterThanOrEqual(row.floorCents);
    }
  });
});

describe("parseEuroToCents", () => {
  it.each([
    ["12", 1200],
    ["12.5", 1250],
    ["12,50", 1250],
    ["  12,5  ", 1250],
    ["0", 0],
    ["0.01", 1],
    ["19.99", 1999],
    ["4.35", 435],
    ["0.1", 10],
    ["0.2", 20],
    ["1.10", 110],
    ["9999999.99", 999999999],
  ])("%j -> %i cents, exactly", (text, cents) => {
    expect(parseEuroToCents(text)).toBe(cents);
  });

  it("0.1 + 0.2 typed separately adds up to exactly 30 cents", () => {
    expect(parseEuroToCents("0.1")! + parseEuroToCents("0.2")!).toBe(30);
  });

  // Ambiguous or invalid text must be refused, never read as some other amount.
  it.each([
    "1 234,50",
    "1,234.50",
    "12.345",
    "1,500",
    "1.005",
    "-3",
    "+3",
    "",
    " ",
    "1e3",
    "0x10",
    "١٢",
    "１２",
    "12.",
    ".5",
    "12,5,0",
    "Infinity",
    "NaN",
    "12€",
    "€12",
    "1".repeat(8),
    "9".repeat(400),
    "9007199254740993",
  ])("refuses %j", (text) => {
    expect(parseEuroToCents(text)).toBeNull();
  });

  it("refuses non-strings without throwing", () => {
    for (const v of [null, undefined, 12, 12.5, {}, []]) expect(parseEuroToCents(v as unknown as string)).toBeNull();
  });

  it("round-trips every amount the input can show: parse(centsToEuroInput(c)) === c", () => {
    const samples = [0, 1, 9, 10, 99, 100, 101, 435, 1999, 100005, 999999999];
    for (let i = 0; i < 5000; i++) samples.push(Math.floor(Math.random() * 1_000_000_000));
    for (const c of samples) expect(parseEuroToCents(centsToEuroInput(c)), String(c)).toBe(c);
  });
});

describe("previewFloorCents agrees with computeFloorCents", () => {
  it("on valid inputs, including zero and the largest amounts the dashboard can parse", () => {
    const max = parseEuroToCents("9999999.99")!;
    const cases = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
      [max, max, max],
      [3200, 600, 1500],
      [1999, 435, 1],
    ];
    for (let i = 0; i < 2000; i++) cases.push([0, 0, 0].map(() => Math.floor(Math.random() * (max + 1))));
    for (const [p, s, m] of cases) {
      const rules = { productionCostCents: p!, shippingCostCents: s!, minMarginCents: m! };
      expect(previewFloorCents(rules), JSON.stringify(rules)).toBe(computeFloorCents(rules));
    }
  });

  // Out of the parser's range the preview may return something, but never a number that passes for a valid floor.
  it("does not show a floor for rules the server refuses (negative, float, overflow)", () => {
    const refusedByServer = [
      { productionCostCents: -100, shippingCostCents: 0, minMarginCents: 0 },
      { productionCostCents: 0.5, shippingCostCents: 0, minMarginCents: 0 },
      { productionCostCents: Number.MAX_SAFE_INTEGER, shippingCostCents: 1, minMarginCents: 1 },
    ];
    for (const rules of refusedByServer) {
      expect(() => computeFloorCents(rules)).toThrow();
      let preview: number | null;
      try {
        preview = previewFloorCents(rules);
      } catch {
        preview = null;
      }
      const looksValid = preview !== null && Number.isSafeInteger(preview) && preview >= 0;
      expect(looksValid, `preview ${preview} for ${JSON.stringify(rules)}`).toBe(false);
    }
  });
});

describe("isolation", () => {
  it("admin route responses carry no CORS header", async () => {
    const list = await (await import("@/app/api/admin/products/route")).GET();
    const save = await put(BASE, body(SEED_RULES, 8900));
    const bad = await put(BASE, "nope");
    for (const res of [list, save, bad]) {
      for (const [key] of res.headers) expect(key.toLowerCase()).not.toMatch(/^access-control-/);
    }
  });

  it("admin route modules export no OPTIONS handler and nothing beyond their method", async () => {
    const list = await import("@/app/api/admin/products/route");
    const one = await import("@/app/api/admin/products/[productId]/route");
    expect(Object.keys(list).filter((k) => k !== "dynamic")).toEqual(["GET"]);
    expect(Object.keys(one)).toEqual(["PUT"]);
  });

  it("GET /api/products exposes no cost, margin or floor after an admin edit", async () => {
    const rules = { productionCostCents: 4111, shippingCostCents: 777, minMarginCents: 1333 }; // floor 6221
    expect((await put(BASE, body(rules, 9999))).status).toBe(200);
    const res = (await import("@/app/api/products/route")).GET();
    const text = await res.text();
    expect(text).not.toMatch(/cost|margin|floor|rules/i);
    for (const n of [4111, 777, 1333, 6221]) expect(text).not.toMatch(new RegExp(`\\b${n}\\b`));
  });

  describe("ESLint keeps buyer-facing folders off the admin feature", () => {
    const eslint = new ESLint({ cwd: ROOT });
    const blocked = async (filePath: string, code: string) => {
      const [result] = await eslint.lintText(code, { filePath: join(ROOT, filePath) });
      return result!.messages.some((m) => m.ruleId === "no-restricted-imports" || m.ruleId === "no-restricted-syntax");
    };
    const buyerFiles = [
      "src/features/negotiation/probe.ts",
      "src/features/widget/probe.tsx",
      "src/features/agent-access/probe.ts",
      "src/features/checkout/probe.ts",
      "src/app/api/negotiations/probe.ts",
      "src/app/api/mcp/probe.ts",
      "src/app/api/creem/probe.ts",
      "src/app/store/probe.tsx",
    ];
    it.each(buyerFiles)("blocks @/features/admin, its files and the dashboard in %s", async (file) => {
      for (const spec of ["@/features/admin", "@/features/admin/money", "@/features/admin/PricingTable", "@/features/admin/index"]) {
        expect(await blocked(file, `import * as x from "${spec}";\nexport const y = x;\n`), spec).toBe(true);
      }
      expect(await blocked(file, 'export const y = () => import("@/features/admin");\n'), "dynamic").toBe(true);
    });

    // DEFECT (pre-existing in eslint.config.mjs): the patterns need "features/admin" in the specifier,
    // so a sibling-relative import ("../admin") from src/features/negotiation is not caught.
    it.each([
      ["src/features/negotiation/probe.ts", "../admin"],
      ["src/features/negotiation/probe.ts", "../admin/money"],
      ["src/features/negotiation/probe.ts", "../admin/index"],
      ["src/app/api/negotiations/probe.ts", "../../../features/admin"],
      ["src/app/api/negotiations/probe.ts", "../../../features/admin/money"],
    ])("blocks a relative import from %s to %s", async (file, spec) => {
      expect(await blocked(file, `import * as x from "${spec}";\nexport const y = x;\n`)).toBe(true);
    });
  });
});

describe("admin edits change what judgeOffer accepts", () => {
  it("raising the floor refuses a price that was accepted before", async () => {
    expect(judgeOffer({ productId: BASE, unitPriceCents: 6000 })).toBe("accepted");
    const rules = { ...SEED_RULES, minMarginCents: 3000 }; // floor 6800
    expect((await put(BASE, body(rules, 8900))).status).toBe(200);
    expect(judgeOffer({ productId: BASE, unitPriceCents: 6000 })).toBe("refused");
    expect(judgeOffer({ productId: BASE, unitPriceCents: 6799 })).toBe("refused");
    expect(judgeOffer({ productId: BASE, unitPriceCents: 6800 })).toBe("accepted");
  });

  it("lowering the floor accepts a price that was refused before", async () => {
    expect(judgeOffer({ productId: BASE, unitPriceCents: 4500 })).toBe("refused");
    const rules = { ...SEED_RULES, minMarginCents: 500 }; // floor 4300
    expect((await put(BASE, body(rules, 8900))).status).toBe(200);
    expect(judgeOffer({ productId: BASE, unitPriceCents: 4500 })).toBe("accepted");
    expect(judgeOffer({ productId: BASE, unitPriceCents: 4299 })).toBe("refused");
  });

  it("a refused admin update does not change any verdict", async () => {
    expect((await put(BASE, body({ ...SEED_RULES, minMarginCents: 0 }, 3799))).status).toBe(400);
    expect(judgeOffer({ productId: BASE, unitPriceCents: 5299 })).toBe("refused");
    expect(judgeOffer({ productId: BASE, unitPriceCents: 5300 })).toBe("accepted");
  });
});
