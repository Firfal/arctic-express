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
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
});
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
    // The demo floors (5300, 10500, 7900) and costs must not appear anywhere.
    for (const n of [5300, 10500, 7900, 3200, 6800, 5400, 1600, 2500]) {
      expect(text).not.toMatch(new RegExp(`\\b${n}\\b`));
    }
  });

  // Issue #5 routes are real now (PR #15), issue #4 routes too (PR #18): checked below against the real behaviour.
  // Issue #3 routes are real since PR #22: checked below too.
  // Issue #2 routes are real with PR #17: checked below too.
  // Issue #8 (Creem webhook) is real with PR #19: checked in tests/independent-checkout.test.ts.
  const implementedIssues = new Set([11, 5, 4, 3, 2, 8, 7]);
  const stubs = API_ROUTES.filter((r) => !implementedIssues.has(r.issue));

  describe("market routes (issue #2, real with PR #17)", () => {
    it("GET /api/market-briefs/[productId] answers 200 with brief null for an unknown product, no CORS header", async () => {
      const { GET } = await import("@/app/api/market-briefs/[productId]/route");
      const res = await GET(new Request("http://localhost/api/market-briefs/x"), {
        params: Promise.resolve({ productId: "prod_unknown" }),
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ brief: null });
    });

    it("POST /api/onboarding refuses a non-http store URL with a 4xx and makes no request", async () => {
      const fetchSpy = vi.fn(async () => {
        throw new Error("no network in this test");
      });
      vi.stubGlobal("fetch", fetchSpy);
      try {
        const { POST } = await import("@/app/api/onboarding/route");
        const res = await POST(
          new Request("http://localhost/api/onboarding", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ storeUrl: "javascript:alert(1)" }),
          }),
        );
        expect([400, 422]).toContain(res.status);
        expect(res.headers.get("access-control-allow-origin")).toBeNull();
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe("pricing routes (issue #3, real since PR #22)", () => {
    it("POST /api/pricing/run answers 200 with no CORS header; with Keenable unreachable nothing moves", async () => {
      // The market service is real since PR #17: cut the network so no competitor price can be observed.
      vi.stubGlobal("fetch", async () => {
        throw new TypeError("fetch failed");
      });
      const { POST } = await import("@/app/api/pricing/run/route");
      const { GET: products } = await import("@/app/api/products/route");
      const before = (await products().json()) as { products: { id: string; listPriceCents: number }[] };
      const res = await POST();
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
      const body = (await res.json()) as { report: { status: string; changes: unknown[]; runId: string } };
      expect(body.report.status).toBe("completed");
      expect(body.report.changes).toEqual([]);
      const after = (await products().json()) as { products: { id: string; listPriceCents: number }[] };
      expect(after.products).toEqual(before.products);
    });

    it("GET /api/pricing/report answers 200 with no CORS header and the latest run", async () => {
      const { GET } = await import("@/app/api/pricing/report/route");
      const res = await GET();
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
      const body = (await res.json()) as { report: { runId: string; status: string } | null };
      expect(body.report?.status).toBe("completed");
    });

    it("GET /api/products still leaks no cost or floor after a pricing run", async () => {
      const { GET } = await import("@/app/api/products/route");
      const text = await GET().text();
      expect(text).not.toMatch(/cost|margin|floor/i);
      for (const n of [5300, 10500, 7900, 3200, 6800, 5400]) expect(text).not.toMatch(new RegExp(`\\b${n}\\b`));
    });

    it("OPTIONS preflight is not offered on the pricing routes", async () => {
      const run = (await import("@/app/api/pricing/run/route")) as Record<string, unknown>;
      const report = (await import("@/app/api/pricing/report/route")) as Record<string, unknown>;
      expect(run.OPTIONS).toBeUndefined();
      expect(report.OPTIONS).toBeUndefined();
    });
  });

  describe("admin routes (issue #4, real since PR #18)", () => {
    const putReq = (productId: string, body: unknown) =>
      new Request(`http://localhost/api/admin/products/${productId}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const ctx = (productId: string) => ({ params: Promise.resolve({ productId }) });
    const rules = { productionCostCents: 3200, shippingCostCents: 600, minMarginCents: 1500 }; // floor 5300

    it("GET /api/admin/products lists the three products (200) with no CORS header", async () => {
      const { GET } = await import("@/app/api/admin/products/route");
      const res = await GET();
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
      const body = (await res.json()) as { products: { product: { id: string }; floorCents: number }[] };
      expect(body.products).toHaveLength(3);
    });

    it("PUT /api/admin/products/[id]: below the floor is 400, unknown product is 404", async () => {
      const { PUT } = await import("@/app/api/admin/products/[productId]/route");
      const under = await PUT(putReq("prod_demo_base_layer", { rules, listPriceCents: 5299 }), ctx("prod_demo_base_layer"));
      expect(under.status).toBe(400);
      expect(await under.json()).toEqual({ error: { code: "bad_request", message: expect.any(String) } });
      const unknown = await PUT(putReq("prod_nope", { rules, listPriceCents: 8900 }), ctx("prod_nope"));
      expect(unknown.status).toBe(404);
      expect(await unknown.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
    });
  });

  describe("negotiation routes (issue #5, real since PR #15)", () => {
    type Handler = (req: Request, ctx: unknown) => Promise<Response>;
    const load = async (path: string) =>
      (await import(/* @vite-ignore */ join(ROOT, "src/app", path, "route.ts"))) as Record<"GET" | "POST", Handler>;
    const ctx = (negotiationId: string) => ({ params: Promise.resolve({ negotiationId }) });
    const post = (path: string, body: string, type = "application/json") =>
      new Request(`http://localhost${path}`, { method: "POST", headers: { "content-type": type }, body });
    function withToken(request: Request, token: string): Request {
      request.headers.set("X-Negotiation-Token", token);
      return request;
    }

    it("POST /api/negotiations creates a negotiation (201) and the view carries no cost or floor", async () => {
      const { POST } = await load("/api/negotiations");
      const res = await POST(
        post("/api/negotiations", JSON.stringify({ productId: "prod_demo_base_layer", buyerKind: "agent", channel: "mcp" })),
        {},
      );
      expect(res.status).toBe(201);
      const { token, ...body } = (await res.json()) as contract.StartNegotiationResponse;
      expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
      const text = JSON.stringify(body);
      expect(text).not.toMatch(/cost|margin|floor|pricing_rules/i);
      for (const n of [5300, 3200, 600, 1500]) expect(text).not.toMatch(new RegExp(`\\b${n}\\b`));
      expect(body.view.negotiation.status).toBe("open");
      expect(body.view.messages).toEqual([]);
    });

    it("POST /api/negotiations: bad body is 400, unknown product is 404, non-JSON is 400", async () => {
      const { POST } = await load("/api/negotiations");
      expect((await POST(post("/api/negotiations", "{}"), {})).status).toBe(400);
      expect((await POST(post("/api/negotiations", "not json", "text/plain"), {})).status).toBe(400);
      const unknown = await POST(
        post("/api/negotiations", JSON.stringify({ productId: "nope", buyerKind: "agent", channel: "mcp" })),
        {},
      );
      expect(unknown.status).toBe(404);
      expect(await unknown.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
    });

    it("GET /api/negotiations/[id]: unknown id is 404, a real id is 200", async () => {
      const { GET } = await load("/api/negotiations/[negotiationId]");
      expect((await GET(new Request("http://localhost/x"), ctx("neg_unknown"))).status).toBe(404);
      const { POST } = await load("/api/negotiations");
      const created = (await (
        await POST(
          post("/api/negotiations", JSON.stringify({ productId: "prod_demo_base_layer", buyerKind: "human", channel: "widget" })),
          {},
        )
      ).json()) as contract.StartNegotiationResponse;
      const id = created.view.negotiation.id;
      expect((await GET(new Request("http://localhost/x"), ctx(id))).status).toBe(404);
      expect((await GET(withToken(new Request("http://localhost/x"), "x".repeat(22)), ctx(id))).status).toBe(404);
      const res = await GET(withToken(new Request("http://localhost/x"), created.token), ctx(id));
      expect(res.status).toBe(200);
      expect(await res.json()).not.toHaveProperty("token");
    });

    it("POST .../messages: unknown negotiation is 404, empty text is 400, no model key is 503 with no half turn", async () => {
      const { POST: postMsg } = await load("/api/negotiations/[negotiationId]/messages");
      const { POST } = await load("/api/negotiations");
      const { GET } = await load("/api/negotiations/[negotiationId]");
      expect((await postMsg(post("/x", JSON.stringify({ text: "hi" })), ctx("neg_unknown"))).status).toBe(404);
      const created = (await (
        await POST(post("/api/negotiations", JSON.stringify({ productId: "prod_demo_base_layer", buyerKind: "agent", channel: "mcp" })), {})
      ).json()) as contract.StartNegotiationResponse;
      const id = created.view.negotiation.id;
      const message = (text: string) => withToken(post("/x", JSON.stringify({ text })), created.token);
      expect((await postMsg(post("/x", JSON.stringify({ text: "hello" })), ctx(id))).status).toBe(404);
      expect((await postMsg(message("  "), ctx(id))).status).toBe(400);
      expect((await postMsg(message("a".repeat(2001)), ctx(id))).status).toBe(400);
      expect((await postMsg(message("a".repeat(16_384)), ctx(id))).status).toBe(400);

      const saved = { p: process.env.NEGOTIATION_MODEL_PROVIDER, a: process.env.ANTHROPIC_API_KEY, t: process.env.ANTHROPIC_AUTH_TOKEN };
      process.env.NEGOTIATION_MODEL_PROVIDER = "anthropic";
      delete process.env.ANTHROPIC_API_KEY;
      delete process.env.ANTHROPIC_AUTH_TOKEN;
      try {
        const res = await postMsg(message("hello"), ctx(id));
        expect(res.status).toBe(503);
        const body = (await res.json()) as { error: { message: string } };
        expect(body.error.message).toMatch(/ANTHROPIC_API_KEY/);
      } finally {
        if (saved.p !== undefined) process.env.NEGOTIATION_MODEL_PROVIDER = saved.p;
        else delete process.env.NEGOTIATION_MODEL_PROVIDER;
        if (saved.a !== undefined) process.env.ANTHROPIC_API_KEY = saved.a;
        if (saved.t !== undefined) process.env.ANTHROPIC_AUTH_TOKEN = saved.t;
      }
      const res = await GET(withToken(new Request("http://localhost/x"), created.token), ctx(id));
      const view = (await res.json()) as contract.GetNegotiationResponse;
      expect(view.view.messages).toEqual([]);
    });

    it("caps persisted buyer messages and allows a retry at the cap", async () => {
      const { getDb, newId, nowIso } = await import("@/lib/db");
      const { POST: start } = await load("/api/negotiations");
      const { POST: send } = await load("/api/negotiations/[negotiationId]/messages");
      const response = await start(post("/api/negotiations", JSON.stringify({ productId: "prod_demo_base_layer", buyerKind: "human", channel: "widget" })), {});
      expect(response.status).toBe(201);
      const { view, token } = (await response.json()) as contract.StartNegotiationResponse;
      const id = view.negotiation.id;
      const db = getDb();
      db.prepare("UPDATE negotiations SET status = 'abandoned' WHERE id = ?").run(id);
      const fixture = db.prepare(`INSERT INTO messages (id, negotiation_id, role, text, client_message_id, created_at)
        VALUES (?, ?, 'buyer', 'hello', ?, ?)`);
      for (let i = 0; i < 19; i++) fixture.run(newId("msg"), id, `fixture_${i}`, nowIso());
      const sendMessage = (clientMessageId: string) => send(withToken(post("/x", JSON.stringify({ text: "hello", clientMessageId })), token), ctx(id));
      expect((await sendMessage("at_cap")).status).toBe(200);
      expect((await sendMessage("over_cap")).status).toBe(429);
      expect((await sendMessage("at_cap")).status).toBe(200);
      const { count } = db.prepare("SELECT COUNT(*) AS count FROM messages WHERE negotiation_id = ? AND role = 'buyer'").get(id) as { count: number };
      expect(count).toBe(20);
    });

    it("limits both negotiation starts and total requests per IP", async () => {
      const { POST: start } = await load("/api/negotiations");
      const { GET } = await load("/api/negotiations/[negotiationId]");
      const startFor = (ip: string) => {
        const request = post("/api/negotiations", JSON.stringify({ productId: "prod_demo_base_layer", buyerKind: "human", channel: "widget" }));
        request.headers.set("x-forwarded-for", ip);
        return start(request, {});
      };
      for (let i = 0; i < 10; i++) expect((await startFor("192.0.2.1")).status).toBe(201);
      expect((await startFor("192.0.2.2, 192.0.2.1")).status).toBe(429);
      expect((await startFor("192.0.2.2")).status).toBe(201);

      const getFor = (ip: string) => GET(new Request("http://localhost/x", { headers: { "x-forwarded-for": ip } }), ctx("neg_unknown"));
      for (let i = 0; i < 119; i++) expect((await getFor("192.0.2.2")).status).toBe(404);
      expect((await getFor("192.0.2.2")).status).toBe(429);
      expect((await getFor("192.0.2.3")).status).toBe(404);
    });
  });
  describe("MCP route (issue #7, real with PR #24)", () => {
    const url = "http://localhost/api/mcp";
    const initialize = (POST: (request: Request) => Promise<Response>) =>
      POST(new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "route-test", version: "1" } },
        }),
      }));

    it("GET requires an initialized MCP session", async () => {
      const { GET } = await import("@/app/api/mcp/route");
      const res = await GET(new Request(url, { headers: { accept: "text/event-stream" } }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32000, message: "Initialize an MCP session first." },
      });
    });

    it("POST initializes an MCP session", async () => {
      const { POST, DELETE } = await import("@/app/api/mcp/route");
      const res = await initialize(POST);
      expect(res.status).toBe(200);
      const sessionId = res.headers.get("mcp-session-id");
      expect(sessionId).toBeTruthy();
      expect(await res.json()).toMatchObject({
        jsonrpc: "2.0",
        id: 1,
        result: { protocolVersion: "2025-03-26", capabilities: { tools: expect.any(Object) } },
      });
      await DELETE(new Request(url, { method: "DELETE", headers: { "mcp-session-id": sessionId! } }));
    });

    it("DELETE terminates an MCP session", async () => {
      const { POST, GET, DELETE } = await import("@/app/api/mcp/route");
      const initialized = await initialize(POST);
      const sessionId = initialized.headers.get("mcp-session-id");
      expect(sessionId).toBeTruthy();
      const headers = { "mcp-session-id": sessionId!, accept: "text/event-stream" };
      expect((await DELETE(new Request(url, { method: "DELETE", headers }))).status).toBe(200);
      const res = await GET(new Request(url, { headers }));
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: { message: "Unknown or expired MCP session." } });
    });
  });

  if (stubs.length > 0) it.each(stubs.flatMap((r) => r.methods.map((m) => [m, r.path, r.issue] as const)))(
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
