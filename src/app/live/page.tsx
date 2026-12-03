/**
 * OWNER: issue #36. /live, the feed the room watches during the pitch:
 * every negotiation and what the agents do in it, as it happens.
 * Read-only, with public prices and checkout status.
 */
import type { Metadata } from "next";
import { LiveFeed } from "@/features/live/LiveFeed";

export const metadata: Metadata = { title: "Live · Arctic Express" };

export default function LivePage() {
  return <LiveFeed />;
}
