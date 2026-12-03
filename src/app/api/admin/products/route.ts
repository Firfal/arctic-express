/**
 * OWNER: issue #4. GET /api/admin/products
 * -> ListAdminProductsResponse (src/lib/admin-contract.ts: carries costs,
 * merchant only). Thin route: call `listAdminProducts` from @/features/admin.
 */
import { notImplemented } from "@/lib/http";

export async function GET(): Promise<Response> {
  return notImplemented(4, "The admin product list");
}
