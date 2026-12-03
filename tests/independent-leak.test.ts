/**
 * Independent tests (second agent) for issue #11: the floor must not leak to buyer-facing
 * code or to the model. Covers the public API, the model tools, the stub routes and the
 * ESLint import restriction (run through the ESLint API on virtual files: nothing is written).
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";
import * as contract from "@/lib/contract";
import { API_ROUTES, NEGOTIATION_TOOLS, type VerdictToolResult } from "@/lib/contract";

const SECRET_WORDS = /floor|cost|margin|minimum|lowest|threshold|reserve|limit/i;
const ROOT = fileURLToPath(new URL("..", import.meta.url));

describe("tools given to the model", () => {
  it("no string anywhere in the tool definitions (names, keys, enums, descriptions) mentions the floor", () => {
    // Only `minimum: 1` on quantity is a JSON Schema keyword, not a word the model reads as a price hint.
    const json = JSON.stringify(NEGOTIATION_TOOLS).replaceAll('"minimum":1', "");
    expect(json).not.toMatch(SECRET_WORDS);
  });

  it("verdict results carry exactly one field, status", () => {
    const sample: VerdictToolResult = { status: "refused" };
    expect(Object.keys(sample)).toEqual(["status"]);
    // Type level: an extra field must not compile.
    // @ts-expect-error a verdict result has no room for a number
    const leaky: VerdictToolResult = { status: "refused", floorCents: 5300 };
    expect(leaky).toBeDefined();
  });

  it("the contract module exports no value that mentions a cost or a floor", () => {
    expect(JSON.stringify(contract)).not.toMatch(/floor|cost|margin/i);
  });

  it("contract.ts imports nothing (so it cannot re-export the admin contract)", () => {
    const src = readFileSync(join(ROOT, "src/lib/contract.ts"), "utf8");
    expect(src).not.toMatch(/^\s*(import|export\s+\*|export\s+\{[^}]*\}\s+from)/m);
  });
});

describe("public routes against a seeded database", () => {
  beforeAll(async () => {
    process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), "arctic-test-")), "test.db");
    const { getDb } = await import("@/lib/db");
    const { seedDemoStore } = await import("@/lib/db/seed");
    seedDemoStore(getDb());
  });

  it("GET /api/health answers ok with the product count", async () => {
    const { GET } = await import("@/app/api/health/route");
    const res = GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, products: 3 });
  });

  it("GET /api/products returns the catalog with no cost, margin or floor field or value", async () => {
    const { GET } = await import("@/app/api/products/route");
    const res = GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { products: Record<string, unknown>[] };
    expect(body.products).toHaveLength(3);
    const allowed = [
      "id",
      "storeId",
      "name",
      "description",
      "imageUrl",
      "listPriceCents",
      "currency",
      "creemProductId",
      "updatedAt",
    ].sort();
    for (const p of body.products) expect(Object.keys(p).sort()).toEqual(allowed);
    const text = JSON.stringify(body);
    expect(text).not.toMatch(/cost|margin|floor/i);
    // The demo floors (5300, 10500, 22000) and costs must not appear anywhere.
    for (const n of [5300, 10500, 22000, 3200, 6800, 14500, 1500, 2500, 6000]) {
      expect(text).not.toMatch(new RegExp(`\\b${n}\\b`));
    }
  });

  const stubs = API_ROUTES.filter((r) => r.issue !== 11);
  it.each(stubs.flatMap((r) => r.methods.map((m) => [m, r.path, r.issue] as const)))(
    "%s %s is a 501 stub that names issue #%i",
    async (method, path, issue) => {
      const mod = (await import(/* @vite-ignore */ join(ROOT, "src/app", path, "route.ts"))) as Record<
        string,
        (req: Request, ctx: unknown) => Response | Promise<Response>
      >;
      const handler = mod[method];
      expect(handler, `${method} exported`).toBeTypeOf("function");
      const res = await handler!(new Request(`http://localhost${path}`, { method }), {
        params: Promise.resolve({ productId: "x", negotiationId: "x" }),
      });
      expect(res.status).toBe(501);
      expect(await res.json()).toEqual({
        error: { code: "not_implemented", message: expect.any(String), issue },
      });
    },
  );
});

describe("ESLint keeps buyer-facing code away from the floor", () => {
  const eslint = new ESLint({ cwd: ROOT });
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

  async function restricted(filePath: string, code: string): Promise<boolean> {
    const [result] = await eslint.lintText(code, { filePath: join(ROOT, filePath) });
    return result!.messages.some((m) => m.ruleId === "no-restricted-imports");
  }

  it.each(buyerFiles)("blocks floor, rules and admin-contract in %s", async (file) => {
    for (const spec of ["@/lib/pricing/floor", "@/lib/pricing/rules", "@/lib/admin-contract"]) {
      expect(await restricted(file, `import * as x from "${spec}";\nexport const y = x;\n`), spec).toBe(true);
    }
  });

  it("blocks a relative path to the floor", async () => {
    expect(
      await restricted("src/features/negotiation/probe.ts", 'import * as x from "../../lib/pricing/floor";\nexport const y = x;\n'),
    ).toBe(true);
  });

  it("allows judgeOffer from the guard", async () => {
    expect(
      await restricted("src/features/negotiation/probe.ts", 'import { judgeOffer } from "@/lib/pricing/guard";\nexport const y = judgeOffer;\n'),
    ).toBe(false);
  });

  it("does not restrict the admin folder (it is allowed to see costs)", async () => {
    expect(
      await restricted("src/features/admin/probe.ts", 'import * as x from "@/lib/pricing/rules";\nexport const y = x;\n'),
    ).toBe(false);
  });

  it.each([
    ["the seed (exports every demo cost)", 'import { DEMO_PRODUCTS } from "@/lib/db/seed";\nexport const y = DEMO_PRODUCTS;\n'],
    ["the admin feature (returns floorCents)", 'import { listAdminProducts } from "@/features/admin";\nexport const y = listAdminProducts;\n'],
  ])("also blocks %s", async (_label, code) => {
    expect(await restricted("src/features/negotiation/probe.ts", code)).toBe(true);
  });

  // Skipped by the builder: `restricted` only counts the rule id no-restricted-imports, and that core rule
  // cannot see import("…"). The path is closed by no-restricted-syntax instead, proven in tests/lint.test.ts.
  it.skip("also blocks a dynamic import of the floor", async () => {
    expect(
      await restricted("src/features/negotiation/probe.ts", 'export const y = () => import("@/lib/pricing/floor");\n'),
    ).toBe(true);
  });
});
