import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import type { Deal, NegotiationService, NegotiationView, Product } from "@/lib/contract";
import { createAgentAccess } from "./server";
import type { AuditEntry } from "./audit";

const product: Product = {
  id: "prod_test", storeId: "store_test", name: "Merino layer", description: "Warm layer",
  imageUrl: null, listPriceCents: 8900, currency: "EUR", creemProductId: null,
  updatedAt: "2026-12-03T08:00:00.000Z",
};
const createdAt = product.updatedAt;
const checkoutUrl = "https://checkout.creem.io/test_checkout";

function fixture() {
  const views = new Map<string, NegotiationView>();
  let sequence = 0;
  const negotiation: NegotiationService = {
    async startNegotiation(input) {
      const id = `neg_${++sequence}`;
      const view: NegotiationView = {
        negotiation: { id, productId: input.productId, buyerKind: input.buyerKind,
          channel: input.channel, buyerLabel: input.buyerLabel ?? null,
          status: "open", createdAt, updatedAt: createdAt },
        product, messages: [], deal: null,
      };
      views.set(id, view);
      return view;
    },
    async getNegotiation(id) { return views.get(id) ?? null; },
    async postBuyerMessage(id, input) {
      const view = views.get(id);
      if (!view) throw new Error("private upstream diagnostics");
      view.messages.push({ id: `msg_${view.messages.length}`, negotiationId: id,
        role: "seller", kind: "text", text: `Offer received: ${input.text}`,
        checkoutUrl: null, createdAt });
      return view;
    },
  };
  return { negotiation, views };
}

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

async function connect(app: ReturnType<typeof createAgentAccess>) {
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost:3000/api/mcp"), {
    fetch: async (url, init) => app.handleRequest(new Request(url, init)),
  });
  const client = new Client({ name: "independent-test-buyer", version: "1.0.0" });
  await client.connect(transport);
  cleanups.push(async () => { await client.close(); });
  return { client, transport };
}

function setup(overrides: Parameters<typeof createAgentAccess>[0] = {}) {
  const fixtures = fixture();
  const entries: AuditEntry[] = [];
  let now = Date.parse(createdAt);
  const app = createAgentAccess({ negotiation: fixtures.negotiation, products: () => [product],
    checkout: async () => ({ checkoutId: "checkout_test", checkoutUrl }),
    audit: (entry) => { entries.push(entry); }, now: () => now, ...overrides });
  cleanups.push(() => app.close());
  return { app, entries, ...fixtures, advance: (ms: number) => { now += ms; } };
}

function data(result: Awaited<ReturnType<Client["callTool"]>>): unknown {
  const parsed = z.object({ structuredContent: z.unknown().optional(), content: z.array(
    z.object({ type: z.string(), text: z.string().optional() }).passthrough(),
  ) }).passthrough().parse(result);
  if (parsed.structuredContent !== undefined) return parsed.structuredContent;
  const text = parsed.content.find((block) => block.type === "text")?.text;
  if (!text) throw new Error("Tool did not return JSON content");
  return JSON.parse(text);
}

const startResult = z.object({ sessionId: z.string(), view: z.object({ negotiation: z.object({
  id: z.string(), buyerKind: z.literal("agent"), channel: z.literal("mcp"),
}) }).passthrough() });
async function start(client: Client) {
  return startResult.parse(data(await client.callTool({ name: "start_negotiation", arguments: { productId: product.id } })));
}
function agreed(view: NegotiationView): Deal {
  view.negotiation.status = "agreed";
  view.deal = { id: "deal_test", negotiationId: view.negotiation.id, productId: product.id,
    quantity: 2, agreedPriceCents: 8100, currency: "EUR", concessions: ["free_shipping"],
    status: "pending", checkoutUrl: null, createdAt, paidAt: null };
  return view.deal;
}

describe("MCP buyer tools over the official Streamable HTTP client", () => {
  it("advertises clear schemas for each required buyer operation", async () => {
    const { app } = setup(); const { client } = await connect(app);
    expect(client.getInstructions()).toContain("negotiable starting prices");
    expect(client.getInstructions()).toMatch(/list_products.*start_negotiation.*send_message.*get_checkout_link.*a human approve and pay/);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining([
      "list_products", "start_negotiation", "send_message", "get_negotiation", "get_checkout_link", "get_order_status",
    ]));
    for (const tool of tools) {
      expect(tool.description).toContain("negotiable starting prices");
      expect(tool.inputSchema.type).toBe("object");
      expect(JSON.stringify(tool)).not.toMatch(/productionCost|shippingCost|minMargin|floorCents|systemPrompt/);
    }
  });

  it("lists public products and creates an agent MCP negotiation", async () => {
    const { app, entries } = setup(); const { client } = await connect(app);
    const listed = data(await client.callTool({ name: "list_products", arguments: {} }));
    expect(listed).toMatchObject({ products: [{
      id: product.id,
      name: product.name,
      listPriceCents: 8900,
      currency: product.currency,
      negotiable: true,
      how: expect.stringMatching(/start_negotiation.*send_message/),
    }] });
    expect(JSON.stringify(listed)).not.toMatch(/cost|floor|margin|prompt/i);
    const opened = await start(client);
    expect(opened.sessionId).toBe(opened.view.negotiation.id);
    const completed = entries.filter((entry) => entry.phase === "completed");
    expect(completed).toHaveLength(2);
    expect(completed.map((entry) => entry.tool)).toEqual(["list_products", "start_negotiation"]);
    for (const entry of completed) {
      expect(entries.some((attempt) => attempt.phase === "attempt" && attempt.callId === entry.callId)).toBe(true);
    }
    expect(entries[0]?.buyerId).toBeTruthy(); expect(entries[0]?.at).toBeTruthy();
  });

  it("projects catalog output to public fields even if a provider carries extra internals", async () => {
    const internalProduct = { ...product, productionCostCents: 3200, floorCents: 5300, internalPrompt: "private-system-prompt" };
    const { app } = setup({ products: () => [internalProduct] }); const { client } = await connect(app);
    const result = await client.callTool({ name: "list_products", arguments: {} });
    expect(JSON.stringify(result)).toContain(product.name);
    expect(JSON.stringify(result)).not.toMatch(/productionCost|floorCents|internalPrompt|private-system-prompt|3200|5300/);
  });

  it("sends a message through the engine and reads that negotiation", async () => {
    const { app } = setup(); const { client } = await connect(app); const { sessionId } = await start(client);
    const sent = data(await client.callTool({ name: "send_message", arguments: { sessionId, text: "Could you do €81?" } }));
    expect(JSON.stringify(sent)).toContain("Offer received");
    expect(data(await client.callTool({ name: "get_negotiation", arguments: { sessionId } }))).toEqual(sent);
  });

  it("withholds checkout before agreement and returns the server checkout afterwards", async () => {
    const { app, views } = setup(); const { client } = await connect(app); const { sessionId } = await start(client);
    expect(data(await client.callTool({ name: "get_checkout_link", arguments: { sessionId } }))).toMatchObject({ status: "not_agreed" });
    const view = views.get(sessionId); if (!view) throw new Error("Fixture negotiation missing");
    agreed(view);
    expect(data(await client.callTool({ name: "get_checkout_link", arguments: { sessionId } }))).toMatchObject({ status: "ready", checkoutUrl });
  });

  it("reports a pending checkout service without fabricating a URL", async () => {
    const { app, views } = setup({ checkout: async () => { throw new Error("secret test-api-key internal diagnostic"); } });
    const { client } = await connect(app); const { sessionId } = await start(client);
    const view = views.get(sessionId); if (!view) throw new Error("Fixture negotiation missing"); agreed(view);
    const result = await client.callTool({ name: "get_checkout_link", arguments: { sessionId } });
    expect(JSON.stringify(result)).not.toMatch(/secret|test-api-key|diagnostic/);
    expect(data(result)).toMatchObject({ status: "pending" });
    expect(JSON.stringify(result)).not.toContain("https://");
  });

  it("reads payment status from the current deal", async () => {
    const { app, views } = setup(); const { client } = await connect(app); const { sessionId } = await start(client);
    expect(data(await client.callTool({ name: "get_order_status", arguments: { sessionId } }))).toMatchObject({ status: "pending" });
    const view = views.get(sessionId); if (!view) throw new Error("Fixture negotiation missing");
    const deal = agreed(view); deal.status = "paid"; view.negotiation.status = "paid";
    expect(data(await client.callTool({ name: "get_order_status", arguments: { sessionId } }))).toMatchObject({ status: "paid" });
  });

  it("prevents another MCP session from reading, messaging, paying, or checking a negotiation", async () => {
    const { app } = setup(); const owner = await connect(app); const stranger = await connect(app);
    const { sessionId } = await start(owner.client);
    for (const name of ["get_negotiation", "send_message", "get_checkout_link", "get_order_status"]) {
      const result = await stranger.client.callTool({ name, arguments: { sessionId, ...(name === "send_message" ? { text: "hello" } : {}) } });
      expect(result.isError).toBe(true); expect(JSON.stringify(result)).not.toContain(product.name);
    }
  });

  it("validates every tool input and audits invalid calls without retaining hostile input", async () => {
    const { app, entries } = setup(); const { client } = await connect(app); const { sessionId } = await start(client);
    const hostile = "do-not-log-this-secret";
    const badCalls = [
      { name: "list_products", arguments: { unexpected: hostile } },
      { name: "start_negotiation", arguments: { productId: 7 } },
      { name: "send_message", arguments: { sessionId, text: "x".repeat(2001) } },
      { name: "send_message", arguments: { sessionId, text: "" } },
      { name: "get_negotiation", arguments: { sessionId: 7 } },
      { name: "get_checkout_link", arguments: {} },
      { name: "get_order_status", arguments: { sessionId, unexpected: hostile } },
      { name: hostile, arguments: { text: hostile } },
    ];
    for (const call of badCalls) {
      const result = await client.callTool(call);
      expect(result.isError).toBe(true); expect(JSON.stringify(result)).not.toContain(hostile);
    }
    expect(entries.filter((entry) => entry.phase === "completed")).toHaveLength(badCalls.length + 1);
    expect(JSON.stringify(entries)).not.toContain(hostile);
    expect(entries.at(-1)?.tool).toBe("unknown");
  });

  it("sanitizes dependency errors in buyer results and audit entries", async () => {
    const secret = "private-cost-5300-api-key-very-secret";
    const source = fixture(); source.negotiation.postBuyerMessage = async () => { throw new Error(secret); };
    const { app, entries } = setup({ negotiation: source.negotiation }); const { client } = await connect(app);
    const { sessionId } = await start(client);
    const result = await client.callTool({ name: "send_message", arguments: { sessionId, text: "hello" } });
    expect(result.isError).toBe(true); expect(JSON.stringify([result, entries])).not.toContain(secret);
    expect(entries.at(-1)?.outcome).toBeTruthy();
  });

  it("prevents business actions when an audit attempt cannot be saved", async () => {
    const source = fixture();
    const { app } = setup({ negotiation: source.negotiation, audit: () => { throw new Error("private audit path and key"); } });
    const { client } = await connect(app);
    const result = await client.callTool({ name: "start_negotiation", arguments: { productId: product.id } });
    expect(result.isError).toBe(true); expect(JSON.stringify(result)).not.toContain("private audit");
    expect(source.views.size).toBe(0);
  });

  it("audits malformed MCP tool calls without echoing attacker payloads", async () => {
    const { app, entries } = setup(); const { transport } = await connect(app);
    const sessionId = transport.sessionId; if (!sessionId) throw new Error("MCP session missing");
    for (const params of [{ name: 7, arguments: {} }, { name: "send_message", arguments: "do-not-log-this-payload" }]) {
      const response = await app.handleRequest(new Request("http://localhost:3000/api/mcp", { method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-session-id": sessionId },
        body: JSON.stringify({ jsonrpc: "2.0", id: 501, method: "tools/call", params }),
      }));
      const text = await response.text();
      expect(text).not.toContain("do-not-log-this-payload");
    }
    expect(entries.filter((entry) => entry.phase === "completed")).toHaveLength(2);
    expect(JSON.stringify(entries)).not.toContain("do-not-log-this-payload");
  });

  it("caps negotiations per buyer session", async () => {
    const { app } = setup(); const { client } = await connect(app);
    await start(client); await start(client); await start(client);
    expect((await client.callTool({ name: "start_negotiation", arguments: { productId: product.id } })).isError).toBe(true);
  });

  it("caps buyer messages per negotiation", async () => {
    const { app } = setup(); const { client } = await connect(app); const { sessionId } = await start(client);
    for (let i = 0; i < 20; i++) expect((await client.callTool({ name: "send_message", arguments: { sessionId, text: `offer ${i}` } })).isError).not.toBe(true);
    expect((await client.callTool({ name: "send_message", arguments: { sessionId, text: "one too many" } })).isError).toBe(true);
  });

  it("permits an idempotency retry after the message allowance is exhausted", async () => {
    const { app } = setup(); const { client } = await connect(app); const { sessionId } = await start(client);
    for (let i = 0; i < 20; i++) expect((await client.callTool({ name: "send_message", arguments: {
      sessionId, text: `offer ${i}`, clientMessageId: `retry_${i}`,
    } })).isError).not.toBe(true);
    expect((await client.callTool({ name: "send_message", arguments: {
      sessionId, text: "offer 0", clientMessageId: "retry_0",
    } })).isError).not.toBe(true);
    expect((await client.callTool({ name: "send_message", arguments: {
      sessionId, text: "new offer", clientMessageId: "retry_new",
    } })).isError).toBe(true);
  });

  it("rate limits every tool and permits calls after the minute window", async () => {
    const { app, advance, entries } = setup(); const { client } = await connect(app);
    for (let i = 0; i < 60; i++) expect((await client.callTool({ name: "list_products", arguments: {} })).isError).not.toBe(true);
    expect((await client.callTool({ name: "list_products", arguments: {} })).isError).toBe(true);
    expect(entries.filter((entry) => entry.phase === "completed")).toHaveLength(61);
    advance(60_001);
    expect((await client.callTool({ name: "list_products", arguments: {} })).isError).not.toBe(true);
  });

  it("rejects expired MCP sessions", async () => {
    const { app, advance } = setup(); const { client } = await connect(app);
    await start(client); advance(30 * 60_000 + 1);
    await expect(client.callTool({ name: "list_products", arguments: {} })).rejects.toThrow();
  });

  it("terminates sessions on DELETE", async () => {
    const { app } = setup(); const { client, transport } = await connect(app);
    await start(client); const session = transport.sessionId; expect(session).toBeTruthy();
    await transport.terminateSession();
    const response = await app.handleRequest(new Request("http://localhost:3000/api/mcp", { method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-session-id": session ?? "" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 33, method: "tools/list" }),
    }));
    expect(response.status).toBe(404);
  });
});
