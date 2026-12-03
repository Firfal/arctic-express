/**
 * OWNER: issue #36. GET /api/live -> LiveFeedResponse (src/features/live/feed.ts).
 * Polled every second by /live. Read-only: there is no other method here.
 * Buyer-safe: public prices only, no cost, margin or floor.
 */
import { jsonError } from "@/lib/http";
import { getLiveFeed } from "@/features/live";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    return Response.json(getLiveFeed(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[live] feed failed:", error instanceof Error ? error.message : error);
    return jsonError(500, "internal", "The live feed is unavailable.");
  }
}
