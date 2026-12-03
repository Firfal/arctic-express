/**
 * OWNER: issue #4. Money helpers for the admin dashboard. Pure: safe in the
 * browser and on the server.
 *
 * Amounts are typed in euros and stored in integer cents. Nothing here goes
 * through a float: the text is split into euros and cents and both parts are
 * read as integers.
 */

/** Up to 9 999 999 euros, with an optional 1 or 2 digit decimal part after "." or ",". */
const EURO_PATTERN = /^(\d{1,7})(?:[.,](\d{1,2}))?$/;

/** "12" -> 1200, "12.5" -> 1250, "12,50" -> 1250. Null for anything else. */
export function parseEuroToCents(text: string): number | null {
  if (typeof text !== "string") return null;
  const match = EURO_PATTERN.exec(text.trim());
  if (!match) return null;
  const euros = Number.parseInt(match[1] ?? "", 10);
  const decimals = match[2] === undefined ? 0 : Number.parseInt(match[2].padEnd(2, "0"), 10);
  return euros * 100 + decimals;
}

/** 1250 -> "12.50". The value an input shows. */
export function centsToEuroInput(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const rest = abs % 100;
  const euros = (abs - rest) / 100;
  return `${sign}${euros}.${String(rest).padStart(2, "0")}`;
}

/** 1234550 -> "€12,345.50". For display. */
export function formatEuro(cents: number): string {
  const text = centsToEuroInput(Math.abs(cents)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${cents < 0 ? "-" : ""}€${text}`;
}

/** Whole cents, zero or more. The only kind of amount the admin accepts. */
export function isCents(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/**
 * What the dashboard shows while the merchant types: production + shipping +
 * minimum margin. The server computes the real floor with `computeFloorCents`
 * and enforces it; a test checks that both always agree.
 */
export function previewFloorCents(rules: {
  productionCostCents: number;
  shippingCostCents: number;
  minMarginCents: number;
}): number {
  return rules.productionCostCents + rules.shippingCostCents + rules.minMarginCents;
}

/** What is left of the list price once production and shipping are paid. May be negative. */
export function marginAtListPriceCents(
  listPriceCents: number,
  productionCostCents: number,
  shippingCostCents: number,
): number {
  return listPriceCents - productionCostCents - shippingCostCents;
}

/** Margin as a share of the list price, in whole percent, rounded down. Integer arithmetic only. */
export function marginPercent(marginCents: number, listPriceCents: number): number | null {
  if (listPriceCents <= 0) return null;
  const scaled = marginCents * 100;
  const rest = ((scaled % listPriceCents) + listPriceCents) % listPriceCents;
  return (scaled - rest) / listPriceCents;
}
