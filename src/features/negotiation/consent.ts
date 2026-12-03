import { amountToCents } from "./policy";

export const CONSENT_FORMAT = "I accept €XX.XX per unit for N units";
export const CONFIRMATION_REQUEST = `To confirm the order, reply with the agreed price and quantity in this format: “${CONSENT_FORMAT}”.`;

// Match the entire reply. A quoted acceptance, a conditional offer, or tool
// instructions containing the same numbers do not authorize a purchase.
const ACCEPTANCE = /^(?:I accept|I agree to|I confirm) €(\d{1,9}(?:[.,]\d{1,2})?) per unit for ([1-9]\d{0,2}) units?( with free shipping)?[.!]?(?: Please (?:close the deal|proceed to checkout)[.!]?)?$/i;

export function readBuyerConsent(text: string) {
  const match = ACCEPTANCE.exec(text);
  if (!match) return null;
  return {
    unitPriceCents: amountToCents(match[1]!),
    quantity: Number(match[2]),
    freeShipping: Boolean(match[3]),
  };
}
