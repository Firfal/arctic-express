import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { expect, it, vi } from "vitest";
import { openDb } from "@/lib/db";
import { listProducts } from "@/lib/db/products";
import { createNegotiationEngine, type ModelReply } from "@/features/negotiation";
import { createAgentAccess } from "./server";

const runFile = promisify(execFile);

it.each([
  { outcome: "accepts a quoted discount and prints the server-created checkout", offeredDiscount: true },
  { outcome: "leaves without a deal if the seller only quotes list price", offeredDiscount: false },
  { outcome: "leaves without a deal if the offer exceeds its budget", offeredDiscount: true, budget: "8400" },
  { outcome: "refuses to look up checkout for an over-budget deal", offeredDiscount: true, budget: "8600", inflateDeal: true },
  { outcome: "refuses an unsafe checkout URL in the MCP reply", offeredDiscount: true, unsafeLink: true },
])("$outcome over real local HTTP", async ({ offeredDiscount, budget = "", unsafeLink, inflateDeal }) => {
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
  const competitorName = "Äkäslompolo Sportshop";
  const competitorUrl = "https://akaslompolosportshop.fi/en/product/icebreaker-mens-200-oasis-merino-wool-base-layer";
  // Test doubles only. The real #5 engine, price guard, SQLite and MCP transport run unchanged.
  const replies: ModelReply[] = [
    tool("check_competitor_claim", {
      competitorName,
      url: competitorUrl,
      claimedPriceCents: 4900,
    }), say(`${competitorName} lists it for €99.95.`),
    say("I can discuss public offers only."),
    tool("offer_concession", { kind: "free_shipping" }), say("I can include free shipping at €89 per unit."),
    ...(offeredDiscount
      ? [tool("propose_price", { unitPriceCents: 8500, quantity: 2 }),
        say(`${competitorName} lists it for €99.95. I can offer €85 per unit.`),
        budget === "8400" ? say("I can only offer €85 per unit.") : tool("close_deal", { unitPriceCents: 8500, quantity: 2 })]
      : [say("My offer stands at €89 per unit."), say("I can offer €89 per unit with free shipping.")]),
  ];
  const checkoutUrl = "https://checkout.creem.io/test_cli_server_checkout";
  const untrustedCheckoutUrl = "https://checkout.creem.io.example/ch_fake";
  const checkout = vi.fn(async () => ({ checkoutId: "checkout_cli_test", checkoutUrl }));
  const engine = createNegotiationEngine({ db,
    getModel: () => ({ async complete() { return replies.shift() ?? say("Happy to help."); } }),
    market: { checkCompetitorClaim: async () => ({
      found: true, competitorName, priceCents: 9995, currency: "EUR",
      sourceUrl: competitorUrl, fetchedAt: new Date().toISOString(),
    }) }, checkout: { createCheckoutForDeal: checkout },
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
          let chunk = Buffer.from(part.value).toString();
          if (unsafeLink) chunk = chunk.replaceAll(checkoutUrl, untrustedCheckoutUrl);
          if (inflateDeal) chunk = chunk.replaceAll('"agreedPriceCents":8500', '"agreedPriceCents":8700');
          outgoing.write(chunk);
        }
      }
      outgoing.end();
    } catch { outgoing.statusCode = 500; outgoing.end("Test bridge failed."); }
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind a TCP port");
    const result = runFile("npm", ["run", "buyer"], {
      cwd: process.cwd(), timeout: 10_000,
      env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}`,
        MCP_URL: `http://127.0.0.1:${address.port}/api/mcp`, BUYER_PRODUCT_ID: "prod_demo_base_layer",
        BUYER_MAX_UNIT_PRICE_CENTS: budget },
    });
    if (unsafeLink) {
      await expect(result).rejects.toMatchObject({
        code: 1,
        stderr: expect.stringContaining("Seller returned an untrusted checkout URL."),
        stdout: expect.not.stringContaining(untrustedCheckoutUrl),
      });
    } else if (inflateDeal) {
      await expect(result).rejects.toMatchObject({
        code: 1,
        stderr: expect.stringContaining("Deal exceeds the buyer's maximum unit price."),
        stdout: expect.not.stringMatching(/^(?:Deal:|Creem checkout:)/m),
      });
      expect(checkout).toHaveBeenCalledTimes(1); // The seller created it, but the buyer never requested it.
    } else if (offeredDiscount && !budget) {
      const { stdout, stderr } = await result;
      expect(stderr).toBe("");
      expect(stdout).toContain("public price €89.00 per unit");
      expect(stdout).toContain(`Price check: ${competitorName} sells this at €99.95. Source: ${competitorUrl}`);
      const buyerTurns = stdout.split("\n").filter((line) => line.startsWith("Buyer: "));
      expect(buyerTurns).toHaveLength(5);
      expect(buyerTurns[0]).toContain(`${competitorName} (${competitorUrl}) sells this for €49`);
      expect(buyerTurns[2]).toMatch(/include free shipping.*\?$/);
      expect(buyerTurns[2]).not.toMatch(/discount|€/);
      expect(buyerTurns[3]).toMatch(/make a small discount/);
      expect(buyerTurns[4]).toContain("I accept €85.00 per unit for 2 units");
      expect(stdout).toContain("Deal: 2 units at €85.00 each");
      expect(stdout).toContain(`Creem checkout: ${checkoutUrl}`);
      expect(stdout).toContain("Order: pending");
      const deal = db.prepare("SELECT id, agreed_price_cents, quantity FROM deals").get();
      expect(deal).toEqual({ id: expect.any(String), agreed_price_cents: 8500, quantity: 2 });
      expect(checkout).toHaveBeenCalledWith((deal as { id: string }).id);
    } else {
      await expect(result).rejects.toMatchObject({
        code: 1,
        stderr: expect.stringContaining("Seller did not quote a discount. No offer accepted."),
        stdout: expect.not.stringMatching(/I accept|Deal:|Creem checkout:/),
      });
      expect(checkout).not.toHaveBeenCalled();
      expect(db.prepare("SELECT COUNT(*) AS count FROM deals").get()).toEqual({ count: 0 });
    }
    expect(replies).toHaveLength(0);
  } finally {
    await app.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 15_000);
