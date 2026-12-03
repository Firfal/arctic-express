/**
 * OWNER: issue #4. GET /api/admin/products
 * -> ListAdminProductsResponse (src/lib/admin-contract.ts: carries costs,
 * merchant only). No CORS header on purpose: see docs/CONTRACT.md.
 */
import { listAdminProducts } from "@/features/admin";
import type { ListAdminProductsResponse } from "@/lib/admin-contract";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const body: ListAdminProductsResponse = { products: await listAdminProducts() };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return jsonError(500, "internal", "Could not load the products.");
  }
}
