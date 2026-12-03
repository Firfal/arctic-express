/**
 * OWNER: issue #11 (foundation). GET /api/health -> HealthResponse.
 * Proves the server runs and the database opens.
 */
import type { HealthResponse } from "@/lib/contract";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export function GET(): Response {
  const row = getDb().prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number };
  const body: HealthResponse = { ok: true, products: row.n };
  return Response.json(body);
}
