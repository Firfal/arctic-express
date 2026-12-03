import type { NextConfig } from "next";

// CORS for the widget when it is installed on another site (owner: #11, see
// docs/CONTRACT.md, "CORS"). The buyer-side API is public and carries no
// cookie, so any origin may call it. Admin, pricing, onboarding and the Creem
// webhook get no CORS header: a browser on another site cannot read them.
const WIDGET_CORS = [
  { key: "Access-Control-Allow-Origin", value: "*" },
  { key: "Access-Control-Allow-Methods", value: "GET, POST, OPTIONS" },
  { key: "Access-Control-Allow-Headers", value: "Content-Type, X-Negotiation-Token" },
  { key: "Access-Control-Max-Age", value: "86400" },
];

const nextConfig: NextConfig = {
  // better-sqlite3 is a native module: keep it out of the server bundle.
  serverExternalPackages: ["better-sqlite3"],
  // `next dev` would otherwise append its own blocks to our AGENTS.md at every
  // start. AGENTS.md is the team's product definition: we point to the bundled
  // Next.js docs from its Stack section instead.
  agentRules: false,
  experimental: { agentUpgrade: false },
  async headers() {
    return [
      { source: "/api/negotiations", headers: WIDGET_CORS },
      { source: "/api/negotiations/:path*", headers: WIDGET_CORS },
      { source: "/api/products", headers: WIDGET_CORS },
    ];
  },
};

export default nextConfig;
