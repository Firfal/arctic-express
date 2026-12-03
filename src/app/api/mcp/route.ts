/**
 * OWNER: issue #7. /api/mcp, the MCP Streamable HTTP endpoint for buyer agents.
 * Tools: `MCP_BUYER_TOOLS` in src/lib/contract.ts, plus `list_products`.
 * Thin route: pass the request to `handleMcpRequest` from @/features/agent-access.
 */
import { handleMcpRequest } from "@/features/agent-access";

export const dynamic = "force-dynamic";

export const POST = handleMcpRequest;
export const GET = handleMcpRequest;
export const DELETE = handleMcpRequest;
