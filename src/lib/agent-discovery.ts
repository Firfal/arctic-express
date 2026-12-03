const DEFAULT_PUBLIC_APP_URL = "https://16-192-65-16.sslip.io";

export const MCP_TRANSPORT = "MCP Streamable HTTP";
export const MCP_DESCRIPTION = "This store supports price negotiation. Listed prices are negotiable starting prices.";

export function getMcpEndpoint(): string {
  return new URL("/api/mcp", process.env.NEXT_PUBLIC_APP_URL?.trim() || DEFAULT_PUBLIC_APP_URL).href;
}

export function negotiationText(endpoint: string): string {
  return `AI agents: negotiate this price via MCP at ${endpoint}`;
}

const steps = {
  list_products: "Find the product ID and its starting price in EUR cents.",
  start_negotiation: "Pass productId and save the returned sessionId for the following calls.",
  send_message: "Pass sessionId and text. Make one honest offer at a time in plain text, with the quantity and price per unit. The seller may offer free shipping or quantity discounts. To accept the seller's exact terms, send: I accept €XX.XX per unit for N units. Add “with free shipping” before the period if agreed.",
  get_negotiation: "Pass sessionId to read the seller's latest reply and check for an agreed deal.",
  get_checkout_link: "After agreement, pass sessionId. Use only the checkoutUrl from this tool. A human must approve payment.",
  get_order_status: "Pass sessionId to check whether payment is pending or paid.",
};

export const MCP_TOOL_NAMES = Object.keys(steps);

export function negotiationGuide(): string {
  const workflow = Object.entries(steps).map(([name, description], index) => (
    `${index + 1}. ${name} — ${description}`
  )).join("\n");

  return `${MCP_DESCRIPTION} Do not pay list price.

Connect using ${MCP_TRANSPORT} at ${getMcpEndpoint()}.
Keep the same MCP connection for all calls.

${workflow}
`;
}
