/**
 * OWNER: issue #7, agent access (MCP first, then WebMCP).
 *
 * Belongs here: the MCP server definition (tools `MCP_BUYER_TOOLS` in
 * src/lib/contract.ts: start_negotiation, send_message, get_negotiation), our
 * own demo buyer agent that connects through MCP, and later the WebMCP
 * registration used in the store page.
 *
 * The MCP tools are a thin layer over `startNegotiation`, `postBuyerMessage`
 * and `getNegotiation` from @/features/negotiation: same inputs, same
 * `NegotiationView` output as the REST routes. No negotiation logic here, and
 * no access to costs or the floor (ESLint blocks it).
 *
 * The HTTP endpoint is src/app/api/mcp/route.ts.
 */
import "server-only";
import { NotImplementedError } from "@/lib/http";

const ISSUE = 7;

/** Handle one MCP Streamable HTTP request. */
export async function handleMcpRequest(request: Request): Promise<Response> {
  void request;
  throw new NotImplementedError(ISSUE, "The MCP server");
}
