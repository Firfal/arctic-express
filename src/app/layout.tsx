/**
 * OWNER: issue #11 (foundation). Root layout, shared by every page.
 * Keep it bare: each area styles itself inside its own folder.
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getMcpEndpoint, MCP_DESCRIPTION } from "@/lib/agent-discovery";

export const metadata: Metadata = {
  title: "Arctic Express",
  description: "A pricing layer for online stores: daily market pricing and open negotiation.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const endpoint = getMcpEndpoint();
  return (
    <html lang="en">
      <head>
        <meta name="agent-negotiation" content={`${MCP_DESCRIPTION} Negotiate via MCP at ${endpoint}`} />
        <link rel="mcp" href={endpoint} />
      </head>
      <body>{children}</body>
    </html>
  );
}
