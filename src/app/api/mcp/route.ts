/**
 * OWNER: issue #7. /api/mcp, the MCP Streamable HTTP endpoint for buyer agents.
 * Tools: `MCP_BUYER_TOOLS` in src/lib/contract.ts.
 * Thin route: pass the request to `handleMcpRequest` from @/features/agent-access.
 */
import { notImplemented } from "@/lib/http";

export async function POST(): Promise<Response> {
  return notImplemented(7, "The MCP server");
}

export async function GET(): Promise<Response> {
  return notImplemented(7, "The MCP server");
}

export async function DELETE(): Promise<Response> {
  return notImplemented(7, "The MCP server");
}
