/**
 * OWNER: issue #4, admin dashboard (costs, margin, list price).
 *
 * Lists products with their pricing rules and floor for the merchant, and
 * saves the merchant's edits. The floor comes from `computeFloorCents`; rules
 * and list price are saved together with `saveRulesAndListPrice`, and the
 * database refuses a list price under the floor whatever this file does.
 *
 * These shapes carry costs: they are in src/lib/admin-contract.ts and go to
 * the admin dashboard only. There is no authentication in the hackathon scope.
 */
import "server-only";
import type { AdminProduct, UpdateAdminProductRequest } from "@/lib/admin-contract";
import { MIN_CHECKOUT_PRICE_CENTS, type ApiErrorCode } from "@/lib/contract";
import { getDb, type Db } from "@/lib/db";
import { getProduct, listProducts } from "@/lib/db/products";
import { computeFloorCents } from "@/lib/pricing/floor";
import { getPricingRules, saveRulesAndListPrice } from "@/lib/pricing/rules";
import type { Product } from "@/lib/contract";
import { formatEuro, isCents } from "./money";

/** A refusal the route turns into an `ApiError` answer. */
export class AdminError extends Error {
  constructor(
    public readonly status: 400 | 404,
    public readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AdminError";
  }
}

function toAdminProduct(product: Product, db: Db): AdminProduct {
  const rules = getPricingRules(product.id, db);
  return { product, rules, floorCents: rules ? computeFloorCents(rules) : null };
}

export async function listAdminProducts(db: Db = getDb()): Promise<AdminProduct[]> {
  return listProducts(db).map((product) => toAdminProduct(product, db));
}

const FIELDS = [
  ["productionCostCents", "Production cost"],
  ["shippingCostCents", "Shipping cost"],
  ["minMarginCents", "Minimum margin"],
] as const;

/** Checks the shape of a request body. Throws `AdminError` 400 with a message the merchant can read. */
export function parseUpdateRequest(body: unknown): UpdateAdminProductRequest {
  const bad = (message: string) => new AdminError(400, "bad_request", message);
  if (typeof body !== "object" || body === null) throw bad("The request body must be a JSON object.");
  const { rules, listPriceCents } = body as { rules?: unknown; listPriceCents?: unknown };
  if (typeof rules !== "object" || rules === null) throw bad("`rules` is required.");
  const source = rules as Record<string, unknown>;
  for (const [key, label] of FIELDS) {
    if (!isCents(source[key])) throw bad(`${label} must be a whole number of cents, zero or more.`);
  }
  if (!isCents(listPriceCents)) throw bad("List price must be a whole number of cents, zero or more.");
  if (listPriceCents < MIN_CHECKOUT_PRICE_CENTS) {
    throw bad(`List price must be at least ${formatEuro(MIN_CHECKOUT_PRICE_CENTS)}.`);
  }
  return {
    rules: {
      productionCostCents: source.productionCostCents as number,
      shippingCostCents: source.shippingCostCents as number,
      minMarginCents: source.minMarginCents as number,
    },
    listPriceCents,
  };
}

/**
 * Saves costs, minimum margin and list price for one product. `input` is
 * checked again here, so a caller cannot skip the validation.
 */
export async function updateAdminProduct(
  productId: string,
  input: UpdateAdminProductRequest,
  db: Db = getDb(),
): Promise<AdminProduct> {
  const { rules, listPriceCents } = parseUpdateRequest(input);
  if (typeof productId !== "string" || !getProduct(productId, db)) {
    throw new AdminError(404, "not_found", "Unknown product.");
  }
  let floorCents: number;
  try {
    floorCents = computeFloorCents(rules);
  } catch {
    throw new AdminError(400, "bad_request", "These amounts are too large.");
  }
  if (listPriceCents < floorCents) {
    throw new AdminError(
      400,
      "bad_request",
      `List price ${formatEuro(listPriceCents)} is below the floor ${formatEuro(floorCents)} (production + shipping + minimum margin). Raise the list price or lower a cost.`,
    );
  }
  try {
    saveRulesAndListPrice(productId, rules, listPriceCents, db);
  } catch {
    // The database is the last line of defence: it refused the save.
    throw new AdminError(400, "bad_request", "The database refused these values: the list price cannot be below the floor.");
  }
  const saved = getProduct(productId, db);
  if (!saved) throw new AdminError(404, "not_found", "Unknown product.");
  return toAdminProduct(saved, db);
}
