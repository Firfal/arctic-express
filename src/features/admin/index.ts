/**
 * OWNER: issue #4, admin dashboard (costs, margin, list price).
 *
 * Belongs here: listing products with their pricing rules and floor for the
 * merchant, and saving the merchant's edits. Use `getPricingRules` and
 * `saveRulesAndListPrice` from @/lib/pricing/rules (rules and list price
 * together, refused if the list price is under the new floor) and
 * `computeFloorCents` from @/lib/pricing/floor. The floor is computed on the server, never in the browser.
 *
 * These shapes carry costs: they are in src/lib/admin-contract.ts and go to
 * the admin dashboard only.
 */
import "server-only";
import type { AdminProduct, UpdateAdminProductRequest } from "@/lib/admin-contract";
import { NotImplementedError } from "@/lib/http";

const ISSUE = 4;

export async function listAdminProducts(): Promise<AdminProduct[]> {
  throw new NotImplementedError(ISSUE, "The admin product list");
}

export async function updateAdminProduct(
  productId: string,
  input: UpdateAdminProductRequest,
): Promise<AdminProduct> {
  void productId;
  void input;
  throw new NotImplementedError(ISSUE, "Saving costs, margin and list price");
}
