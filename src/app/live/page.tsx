/**
 * OWNER: issue #36. /live, the feed the room watches during the pitch:
 * every negotiation and what the agents do in it, as it happens.
 * Read-only and buyer-safe: no cost, no margin, no floor.
 */
import type { Metadata } from "next";
import { LiveFeed } from "@/features/live/LiveFeed";

export const metadata: Metadata = { title: "Live · Arctic Express" };

export default function LivePage() {
  return <LiveFeed />;
}
