/**
 * OWNER: issue #11 (foundation). GET /api/products -> ListProductsResponse.
 * The public catalog: no cost, no margin, no floor.
 */
import type { ListProductsResponse } from "@/lib/contract";
import { listProducts } from "@/lib/db/products";

export const dynamic = "force-dynamic";

export function GET(): Response {
  const body: ListProductsResponse = { products: listProducts() };
  return Response.json(body);
}
