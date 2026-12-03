import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // better-sqlite3 is a native module: keep it out of the server bundle.
  serverExternalPackages: ["better-sqlite3"],
  // `next dev` would otherwise append its own blocks to our AGENTS.md at every
  // start. AGENTS.md is the team's product definition: we point to the bundled
  // Next.js docs from its Stack section instead.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
