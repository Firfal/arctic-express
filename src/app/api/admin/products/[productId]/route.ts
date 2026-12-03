/**
 * OWNER: issue #4. PUT /api/admin/products/[productId]
 * UpdateAdminProductRequest -> UpdateAdminProductResponse
 * (src/lib/admin-contract.ts: carries costs, merchant only).
 * Thin route: call `updateAdminProduct` from @/features/admin.
 */
import { notImplemented } from "@/lib/http";

export async function PUT(
  _request: Request,
  { params }: { params: Promise<{ productId: string }> },
): Promise<Response> {
  await params;
  return notImplemented(4, "Saving costs, margin and list price");
}
