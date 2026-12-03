/**
 * OWNER: issue #37. GET /api/admin/activity -> AdminActivity
 * (src/features/admin/activity-types.ts). Read-only. Carries the margin over
 * the floor: merchant only, no CORS header on purpose (docs/CONTRACT.md).
 * The admin page polls it.
 */
import { loadAdminActivity } from "@/features/admin/activity";
import type { AdminActivity } from "@/features/admin/activity-types";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const body: AdminActivity = loadAdminActivity();
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return jsonError(500, "internal", "Could not load the activity.");
  }
}
