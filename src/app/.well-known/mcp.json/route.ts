import { getMcpEndpoint, MCP_DESCRIPTION, MCP_TOOL_NAMES } from "@/lib/agent-discovery";

export function GET(): Response {
  return Response.json({
    name: "arctic-express-seller",
    description: MCP_DESCRIPTION,
    endpoint: getMcpEndpoint(),
    transport: "streamable-http",
    tools: MCP_TOOL_NAMES,
  });
}
