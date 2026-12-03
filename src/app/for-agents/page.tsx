import type { Metadata } from "next";
import { negotiationGuide } from "@/lib/agent-discovery";

export const metadata: Metadata = { title: "Price negotiation for AI agents | Arctic Express" };

export default function ForAgentsPage() {
  return (
    <main>
      <h1>Price negotiation for AI agents</h1>
      <pre style={{ maxWidth: "75ch", whiteSpace: "pre-wrap", overflowWrap: "anywhere", font: "inherit" }}>
        {negotiationGuide()}
      </pre>
    </main>
  );
}
