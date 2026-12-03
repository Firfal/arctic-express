import "server-only";
import { randomUUID } from "node:crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, ToolSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { CheckoutService, NegotiationService, NegotiationView, Product } from "@/lib/contract";
import { isCreemCheckoutUrl } from "@/lib/creem-checkout-url";
import * as negotiationService from "@/features/negotiation";
import { createCheckoutForDeal } from "@/features/checkout";
import { listProducts } from "@/lib/db/products";
import { writeAudit, type AuditEntry } from "./audit";
import { BUYER_SAFETY, isBuyerToolName, toolDefinitions } from "./tools";

interface Options {
  negotiation?: NegotiationService;
  products?: () => Product[];
  checkout?: CheckoutService["createCheckoutForDeal"];
  audit?: (entry: AuditEntry) => void;
  now?: () => number;
}
const TTL_MS = 30 * 60_000;
const safeError = (text: string): CallToolResult => ({ isError: true, content: [{ type: "text", text }] });
const result = (value: Record<string, unknown>): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value,
});
function httpError(status: number, message: string): Response {
  return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }, { status });
}

/** Official SDK transport. Business decisions stay in #5 and checkout stays in #8. */
export function createAgentAccess(options: Options = {}) {
  const engine = options.negotiation ?? negotiationService;
  const products = options.products ?? listProducts;
  const checkout = options.checkout ?? createCheckoutForDeal;
  const audit = options.audit ?? writeAudit;
  const now = options.now ?? Date.now;
  const sessions = new Map<string, {
    server: Server;
    transport: WebStandardStreamableHTTPServerTransport;
    expiresAt: number;
    requestWindow: number;
    requests: number;
  }>();
  let initWindow = now();
  let initCount = 0;

  async function createSession() {
    const buyerId = randomUUID();
    const owned = new Map<string, { messages: number; clientIds: Set<string> }>();
    let starts = 0;
    let callWindow = now();
    let calls = 0;
    // Low-level SDK dispatch audits invalid calls and redacts validation errors too.
    const server = new Server({ name: "arctic-express-seller", version: "1.0.0" }, {
      capabilities: { tools: {} },
      instructions: `Negotiate for the buyer using public catalog prices. Start a session, send offers as text, then get the server-created checkout link after agreement. Amounts are EUR cents. Keep the same MCP session for all calls. ${BUYER_SAFETY}`,
    });
    const tools = Object.entries(toolDefinitions).map(([name, definition]) => ToolSchema.parse({
      name, description: definition.description,
      inputSchema: z.toJSONSchema(definition.schema),
    }));
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const tool = typeof request.params.name === "string" && isBuyerToolName(request.params.name) ? request.params.name : "unknown";
      const entry: AuditEntry = { at: new Date(now()).toISOString(), buyerId, tool, callId: randomUUID(), phase: "attempt", outcome: "unavailable" };
      // Record attempt before invoking the engine. A failed audit write prevents the action.
      try { audit({ ...entry }); } catch { return safeError("Agent service unavailable. Try again later."); }
      try {
        if (now() - callWindow >= 60_000) { callWindow = now(); calls = 0; }
        if (++calls > 60) { entry.outcome = "limited"; return safeError("Session rate limit reached. Wait one minute."); }
        if (tool === "unknown") { entry.outcome = "invalid"; return safeError("Unknown buyer tool."); }
        const parsed = toolDefinitions[tool].schema.safeParse(request.params.arguments === undefined ? {} : request.params.arguments);
        if (!parsed.success) { entry.outcome = "invalid"; return safeError("Invalid tool arguments. Follow the tool input schema."); }
        const input = parsed.data;
        let value: Record<string, unknown>;
        if (tool === "list_products") {
          value = { products: products().map((p) => ({ id: p.id, name: p.name, description: p.description, listPriceCents: p.listPriceCents, currency: p.currency })) };
        } else if (tool === "start_negotiation" && "productId" in input) {
          if (starts >= 3) { entry.outcome = "limited"; return safeError("Session negotiation limit reached."); }
          starts++;
          const view = await engine.startNegotiation({ productId: input.productId, buyerLabel: input.buyerLabel, buyerKind: "agent", channel: "mcp" });
          owned.set(view.negotiation.id, { messages: 0, clientIds: new Set() });
          entry.negotiationId = view.negotiation.id;
          value = { sessionId: view.negotiation.id, view };
        } else if ("sessionId" in input) {
          const state = owned.get(input.sessionId);
          if (!state) { entry.outcome = "invalid"; return safeError("Unknown negotiation session on this connection."); }
          entry.negotiationId = input.sessionId;
          let view: NegotiationView | null;
          if (tool === "send_message" && "text" in input) {
            const retry = input.clientMessageId && state.clientIds.has(input.clientMessageId);
            if (!retry && state.messages >= 20) { entry.outcome = "limited"; return safeError("Negotiation message limit reached."); }
            if (!retry) {
              state.messages++;
              if (input.clientMessageId) state.clientIds.add(input.clientMessageId);
            }
            view = await engine.postBuyerMessage(input.sessionId, { text: input.text, clientMessageId: input.clientMessageId });
          } else {
            view = await engine.getNegotiation(input.sessionId);
          }
          if (!view) { entry.outcome = "invalid"; return safeError("Unknown negotiation session on this connection."); }
          if (tool === "get_checkout_link") {
            if (!view.deal || !["agreed", "paid"].includes(view.negotiation.status)) {
              value = { status: "not_agreed" };
            } else {
              const url = view.deal.checkoutUrl ?? (await checkout(view.deal.id)).checkoutUrl;
              if (!isCreemCheckoutUrl(url)) throw new Error("Unavailable");
              value = { status: "ready", checkoutUrl: url };
            }
          } else if (tool === "get_order_status") {
            value = { status: view.deal?.status === "paid" ? "paid" : "pending" };
          } else { value = { view }; }
        } else { entry.outcome = "invalid"; return safeError("Invalid tool arguments. Follow the tool input schema."); }
        entry.outcome = "ok";
        return result(value);
      } catch {
        if (tool === "get_checkout_link") return result({ status: "pending" });
        return safeError("Agent service unavailable. Try again later.");
      } finally {
        // Never log a thrown exception or the input. Audit is append-only, attempt + outcome.
        try { audit({ ...entry, phase: "completed" }); } catch { /* The attempt was already recorded. */ }
      }
    });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: randomUUID,
      enableJsonResponse: true,
      maxRequestBodySize: 16_384,
      onsessionclosed: async (id) => { sessions.delete(id); await server.close(); },
    });
    await server.connect(transport);
    // SDK parses and bounds the wire body first. Audit malformed calls before its
    // stricter tool-envelope validation, and return a fixed error with no payload.
    const receive = transport.onmessage;
    transport.onmessage = (message, extra) => {
      if ("method" in message && message.method === "tools/call" && "id" in message &&
          !CallToolRequestSchema.safeParse(message).success) {
        const name = message.params?.name;
        const entry: AuditEntry = {
          at: new Date(now()).toISOString(), buyerId, callId: randomUUID(), phase: "attempt",
          tool: typeof name === "string" && isBuyerToolName(name) ? name : "unknown", outcome: "invalid",
        };
        try { audit(entry); audit({ ...entry, phase: "completed" }); } catch { /* No business action occurs. */ }
        void transport.send({ jsonrpc: "2.0", id: message.id,
          error: { code: -32602, message: "Invalid tool call. Follow the tool input schema." },
        }, { relatedRequestId: message.id }).catch(() => undefined);
        return;
      }
      receive?.(message, extra);
    };
    return { server, transport, expiresAt: now() + TTL_MS, requestWindow: now(), requests: 0 };
  }
  return {
    async handleRequest(request: Request): Promise<Response> {
      // Browser callers must be same-origin. Server MCP clients normally send no Origin.
      const origin = request.headers.get("origin");
      if (origin && origin !== new URL(request.url).origin) return httpError(403, "Origin refused.");
      for (const [id, session] of sessions) {
        if (session.expiresAt <= now()) { sessions.delete(id); await session.server.close(); }
      }
      const id = request.headers.get("mcp-session-id");
      if (id) {
        const session = sessions.get(id);
        if (!session) return httpError(404, "Unknown or expired MCP session.");
        if (now() - session.requestWindow >= 60_000) { session.requestWindow = now(); session.requests = 0; }
        if (++session.requests > 120) return httpError(429, "Session request limit reached.");
        return session.transport.handleRequest(request);
      }
      if (request.method !== "POST") return httpError(400, "Initialize an MCP session first.");
      if (now() - initWindow >= 60_000) { initWindow = now(); initCount = 0; }
      if (++initCount > 30 || sessions.size >= 100) return httpError(429, "Session capacity reached. Try again later.");
      const session = await createSession();
      const response = await session.transport.handleRequest(request);
      if (session.transport.sessionId && response.ok) sessions.set(session.transport.sessionId, session);
      else await session.server.close();
      return response;
    },
    async close(): Promise<void> {
      await Promise.all([...sessions.values()].map((session) => session.server.close()));
      sessions.clear();
    },
  };
}
