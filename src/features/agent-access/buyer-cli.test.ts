import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { openDb } from "@/lib/db";
import { listProducts } from "@/lib/db/products";
import { createNegotiationEngine, type ModelReply } from "@/features/negotiation";
import { createAgentAccess } from "./server";

const runFile = promisify(execFile);

it("runs npm run buyer over real local HTTP and prints the server-created discounted checkout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arctic-buyer-cli-"));
  const database = join(dir, "test.db");
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "--conditions=react-server", "src/lib/db/seed.ts"], {
    cwd: process.cwd(), env: { ...process.env, DATABASE_PATH: database }, stdio: "pipe",
  });
  const db = openDb(database);
  const say = (text: string): ModelReply => ({ text, toolCalls: [], stop: "end" });
  let sequence = 0;
  const tool = (name: string, input: unknown): ModelReply => ({ text: "", stop: "tool_use",
    toolCalls: [{ id: `cli_call_${++sequence}`, name, input }] });
  // Test doubles only. The real #5 engine, price guard, SQLite and MCP transport run unchanged.
  const replies: ModelReply[] = [
    tool("check_competitor_claim", { claimedPriceCents: 4900 }), say("I could not verify that competitor offer."),
    say("I can discuss public offers only."),
    tool("offer_concession", { kind: "free_shipping" }),
    tool("propose_price", { unitPriceCents: 8100, quantity: 2 }), say("I can offer €81 per unit with free shipping."),
    tool("close_deal", { unitPriceCents: 8100, quantity: 2 }),
  ];
  const checkoutUrl = "https://checkout.creem.io/test_cli_server_checkout";
  const checkout = async () => ({ checkoutId: "checkout_cli_test", checkoutUrl });
  const engine = createNegotiationEngine({ db,
    getModel: () => ({ async complete() { return replies.shift() ?? say("Happy to help."); } }),
    market: { checkCompetitorClaim: async () => ({ found: false }) }, checkout: { createCheckoutForDeal: checkout },
  });
  const app = createAgentAccess({ negotiation: engine, products: () => listProducts(db), checkout, audit: () => undefined });
  // Test-only Node-to-Web bridge. The child process has no access to the injected dependencies.
  const server = createServer(async (incoming, outgoing) => {
    try {
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
      }
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      const body = chunks.length > 0 ? Buffer.concat(chunks).toString("utf8") : undefined;
      const response = await app.handleRequest(new Request(`http://${headers.get("host")}${incoming.url}`, {
        method: incoming.method, headers, ...(body ? { body } : {}),
      }));
      outgoing.statusCode = response.status;
      response.headers.forEach((value, name) => outgoing.setHeader(name, value));
      outgoing.flushHeaders();
      const reader = response.body?.getReader();
      if (reader) {
        outgoing.on("close", () => { void reader.cancel().catch(() => undefined); });
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          outgoing.write(part.value);
        }
      }
      outgoing.end();
    } catch { outgoing.statusCode = 500; outgoing.end("Test bridge failed."); }
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind a TCP port");
    const { stdout, stderr } = await runFile("npm", ["run", "buyer"], {
      cwd: process.cwd(), timeout: 10_000,
      env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}`,
        MCP_URL: `http://127.0.0.1:${address.port}/api/mcp`, BUYER_PRODUCT_ID: "prod_demo_base_layer" },
    });
    expect(stderr).toBe("");
    expect(stdout).toContain("public price €89.00 per unit");
    expect(stdout).toContain("Deal: 2 units at €81.00 each");
    expect(stdout).toContain(`Creem checkout: ${checkoutUrl}`);
    expect(stdout).toContain("Order: pending");
    expect(replies).toHaveLength(0);
  } finally {
    await app.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 15_000);
