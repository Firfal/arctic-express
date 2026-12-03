/**
 * OWNER: issue #36, the live agent feed shown on a big screen during the pitch.
 *
 * Read-only and buyer-safe: it reads negotiations, messages, deals and the MCP
 * audit trail, never `pricing_rules`, costs or the floor, and changes nothing.
 */
import "server-only";
import { readAudit } from "@/features/agent-access/audit";
import { listRecentViews } from "@/features/negotiation/store";
import { getDb } from "@/lib/db";
import { buildLiveFeed, type LiveFeedResponse } from "./feed";

export type { LiveEvent, LiveFeedResponse, LiveItem, LiveMessage, LiveNegotiation, LiveStatus } from "./feed";

export function getLiveFeed(): LiveFeedResponse {
  return buildLiveFeed(listRecentViews(getDb(), 30), readAudit(), new Date().toISOString());
}
