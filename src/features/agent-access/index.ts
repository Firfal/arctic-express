/**
 * OWNER: issue #7, agent access (MCP first, then WebMCP).
 *
 * The MCP server for buyer agents: a thin layer over `startNegotiation`,
 * `postBuyerMessage` and `getNegotiation` from @/features/negotiation, the
 * same functions the REST routes (and so the chat widget) call. Same inputs,
 * same `NegotiationView` output. No negotiation logic here, and no access to
 * costs or the floor (ESLint blocks it).
 *
 * Stateless Streamable HTTP: every request gets a fresh server and transport,
 * the negotiation id is the only state and the client holds it. That keeps the
 * endpoint working across Next.js reloads and behind any host.
 *
 * WebMCP (tools registered in the page) lives with the widget:
 * public/widget/widget.js. See docs/widget.md.
 *
 * The HTTP endpoint is src/app/api/mcp/route.ts.
 */
import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { getNegotiation, postBuyerMessage, startNegotiation } from "@/features/negotiation";
import type { NegotiationView } from "@/lib/contract";
import { listProducts } from "@/lib/db/products";
import { NotImplementedError } from "@/lib/http";

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const ok = (value: unknown): ToolResult => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const fail = (message: string): ToolResult => ({ content: [{ type: "text", text: message }], isError: true });

/** Run a tool and turn any failure into an MCP tool error the agent can read. */
async function guarded(run: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof NotImplementedError) return fail(error.message);
    console.error("[mcp] tool failed", error);
    return fail("The store could not handle this request. Try again.");
  }
}

/**
 * What a buyer agent needs after each step, read straight from the view:
 * where the negotiation stands, the checkout link once the SERVER has posted
 * it, and whether the payment is confirmed.
 */
function describe(view: NegotiationView) {
  const link = view.messages.findLast((m) => m.kind === "checkout_link");
  return {
    negotiationId: view.negotiation.id,
    status: view.negotiation.status,
    checkoutUrl: link?.checkoutUrl ?? view.deal?.checkoutUrl ?? null,
    paymentStatus: view.deal ? view.deal.status : "none",
    view,
  };
}

function buildServer(): McpServer {
  const server = new McpServer({ name: "arctic-express-store", version: "0.1.0" });

  server.registerTool(
    "list_products",
    {
      description:
        "List the products of this store: id, name, description and list price in cents (EUR). Use an id with start_negotiation.",
      inputSchema: {},
    },
    () => guarded(async () => ok({ products: listProducts() })),
  );

  server.registerTool(
    "start_negotiation",
    {
      description:
        "Open a price negotiation with the store's agent on one product. Returns the negotiation, including its id and the store agent's first message.",
      inputSchema: {
        productId: z.string().describe("A product id from list_products."),
        buyerLabel: z.string().max(80).optional().describe("A short name for you or your user, shown to the store."),
      },
    },
    ({ productId, buyerLabel }) =>
      guarded(async () =>
        ok(describe(await startNegotiation({ productId, buyerKind: "agent", channel: "mcp", buyerLabel }))),
      ),
  );

  server.registerTool(
    "send_message",
    {
      description:
        "Say something to the store's agent: an offer, a counteroffer, a question, or that you accept. Returns the negotiation with the store agent's reply. When a deal is agreed, checkoutUrl holds the payment link created by the store.",
      inputSchema: {
        negotiationId: z.string(),
        text: z.string().min(1).max(4000),
        clientMessageId: z.string().max(100).optional().describe("Send the same id again to retry safely."),
      },
    },
    ({ negotiationId, text, clientMessageId }) =>
      guarded(async () => ok(describe(await postBuyerMessage(negotiationId, { text, clientMessageId })))),
  );

  server.registerTool(
    "get_negotiation",
    {
      description:
        "Read a negotiation again: all messages, the deal, the checkout link (checkoutUrl) and the payment status (none, pending or paid).",
      inputSchema: { negotiationId: z.string() },
    },
    ({ negotiationId }) =>
      guarded(async () => {
        const view = await getNegotiation(negotiationId);
        return view ? ok(describe(view)) : fail("No negotiation with this id.");
      }),
  );

  return server;
}

/** Handle one MCP Streamable HTTP request. */
export async function handleMcpRequest(request: Request): Promise<Response> {
  const server = buildServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}
