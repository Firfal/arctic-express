/**
 * THE ONLY DOOR between buyer-facing code and the floor (issue #11). Server-only.
 *
 * The negotiation engine (#5), the MCP server (#7) and the checkout (#8) call
 * `judgeOffer` and get "accepted" or "refused". They never see a cost, a
 * margin or the floor, so they cannot put one in a prompt, a tool result or a
 * message by accident.
 *
 * Do not add a function here that returns a number.
 */
import "server-only";
import type { PriceVerdict } from "@/lib/contract";
import { getDb, type Db } from "@/lib/db";
import { judgePrice } from "./floor";
import { getPricingRules } from "./rules";

export interface Offer {
  /** Untrusted too: anything that is not a string is refused. */
  productId: unknown;
  /** Price per unit, integer cents. Comes from the model or the buyer: untrusted. */
  unitPriceCents: unknown;
}

/**
 * Is this offer acceptable for this product? Fails closed: unknown product,
 * missing rules or a malformed price are refused.
 */
export function judgeOffer(offer: Offer, db: Db = getDb()): PriceVerdict {
  if (typeof offer.productId !== "string") return "refused";
  return judgePrice(getPricingRules(offer.productId, db), offer.unitPriceCents);
}
