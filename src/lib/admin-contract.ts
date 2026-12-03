/**
 * MERCHANT-ONLY CONTRACT (issue #11). Shapes of the admin routes (issue #4).
 *
 * These types carry the merchant's costs and the floor. They go to the admin
 * dashboard and nowhere else: never into a prompt, a tool description, a tool
 * result, a negotiation route or the widget. ESLint blocks this import from
 * buyer-facing folders (see eslint.config.mjs).
 */
import type { Cents, Product } from "./contract";

/** What the merchant sets per product. Integer cents, never negative. */
export interface PricingRulesInput {
  productionCostCents: Cents;
  shippingCostCents: Cents;
  minMarginCents: Cents;
}

/** One row of the admin dashboard. */
export interface AdminProduct {
  product: Product;
  /** Null until the merchant has set them. Without rules, every offer is refused. */
  rules: PricingRulesInput | null;
  /** production + shipping + minimum margin, computed by the server. */
  floorCents: Cents | null;
}

/** GET /api/admin/products */
export interface ListAdminProductsResponse {
  products: AdminProduct[];
}

/** PUT /api/admin/products/[productId] */
export interface UpdateAdminProductRequest {
  rules: PricingRulesInput;
  /** Refused with 400 if it is below the floor implied by `rules`. */
  listPriceCents: Cents;
}
export interface UpdateAdminProductResponse {
  product: AdminProduct;
}
