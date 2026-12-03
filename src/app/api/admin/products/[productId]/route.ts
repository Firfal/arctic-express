/**
 * OWNER: issue #4. PUT /api/admin/products/[productId]
 * UpdateAdminProductRequest -> UpdateAdminProductResponse
 * (src/lib/admin-contract.ts: carries costs, merchant only).
 * No CORS header on purpose: see docs/CONTRACT.md.
 */
import { AdminError, parseUpdateRequest, updateAdminProduct } from "@/features/admin";
import type { UpdateAdminProductResponse } from "@/lib/admin-contract";
import { jsonError } from "@/lib/http";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ productId: string }> },
): Promise<Response> {
  const { productId } = await params;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return jsonError(400, "bad_request", "The request body must be JSON.");
  }
  try {
    const body: UpdateAdminProductResponse = {
      product: await updateAdminProduct(productId, parseUpdateRequest(json)),
    };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AdminError) return jsonError(error.status, error.code, error.message);
    return jsonError(500, "internal", "Could not save the product.");
  }
}
