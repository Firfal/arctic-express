/**
 * OWNER: issue #3. The pricing rule, as pure functions on integer cents.
 * No database, no clock, no network: everything here is decided from its inputs.
 *
 * The rule, in one sentence (shown to the merchant in the report):
 */
import type { Cents } from "@/lib/contract";
import { formatEuro } from "./format";

/** A price moves by at most this share of the day's opening price, per day. */
export const MAX_MOVE_PERCENT = 10;
/** A clean price is a whole number of euros. */
export const CLEAN_STEP_CENTS = 100;
/** The lowest list price the catalog accepts. */
const MIN_LIST_PRICE_CENTS = 100;

export const PRICING_RULE_SENTENCE = `Each list price moves to the median competitor price, rounded to a whole euro, by at most ${MAX_MOVE_PERCENT}% a day, and never below the product's floor.`;

/** Present in the reason of every decision where the floor stopped a decrease. */
export const FLOOR_HELD_PHRASE = "The floor held";
/** Present in the reason of every decision taken without competitor prices. */
export const NO_MARKET_DATA_PHRASE = "No market data";

export interface DecisionInput {
  /** The list price right now. */
  currentCents: Cents;
  /** The list price before today's first automatic change (equals current on a first run). */
  anchorCents: Cents;
  /** Production + shipping + minimum margin, or null when the merchant set no rules. */
  floorCents: Cents | null;
  /** Competitor prices found for this product. Empty means no market data. */
  competitorPricesCents: readonly Cents[];
}

export interface Decision {
  newPriceCents: Cents;
  /** Median competitor price, or null without market data. */
  marketPriceCents: Cents | null;
  floorHeld: boolean;
  capped: boolean;
  reason: string;
}

/** Median in whole cents. With an even count, the lower-rounded middle. */
export function medianCents(values: readonly Cents[]): Cents | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const upper = sorted[mid] as Cents;
  return sorted.length % 2 === 1 ? upper : Math.floor(((sorted[mid - 1] as Cents) + upper) / 2);
}

/** Twice the true median: an integer even when the median falls on a half cent. */
function twiceMedian(values: readonly Cents[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const upper = sorted[mid] as Cents;
  return sorted.length % 2 === 1 ? 2 * upper : (sorted[mid - 1] as Cents) + upper;
}

export function roundUpToClean(cents: Cents): Cents {
  return Math.ceil(cents / CLEAN_STEP_CENTS) * CLEAN_STEP_CENTS;
}

export function roundDownToClean(cents: Cents): Cents {
  return Math.floor(cents / CLEAN_STEP_CENTS) * CLEAN_STEP_CENTS;
}

/** The lowest clean price that is not under the floor. */
export function lowestCleanPriceAtOrAbove(floorCents: Cents): Cents {
  return roundUpToClean(Math.max(floorCents, MIN_LIST_PRICE_CENTS));
}

function competitors(count: number): string {
  return count === 1 ? "1 competitor" : `${count} competitors`;
}

export function decidePrice(input: DecisionInput): Decision {
  const { currentCents, anchorCents, floorCents, competitorPricesCents } = input;
  const keep = (reason: string, extra: Partial<Decision> = {}): Decision => ({
    newPriceCents: currentCents,
    marketPriceCents: null,
    floorHeld: false,
    capped: false,
    reason,
    ...extra,
  });

  const market = medianCents(competitorPricesCents);
  if (market === null) {
    return keep(`${NO_MARKET_DATA_PHRASE}: no competitor price was found, so the price was left unchanged.`);
  }
  // Twice the true median, so that a half cent (even count) is kept as an integer
  // until the whole-euro rounding, which goes toward the current price.
  const twiceMarket = twiceMedian(competitorPricesCents);
  const seen = `the market median is ${formatEuro(market)} across ${competitors(competitorPricesCents.length)}`;
  if (floorCents === null) {
    return keep(`No floor is set for this product, so its price is never changed automatically (${seen}).`, {
      marketPriceCents: market,
    });
  }

  // 1. Toward the median, at most MAX_MOVE_PERCENT of the day's opening price.
  const marketIsLower = twiceMarket < 2 * currentCents;
  const maxMove = Math.floor((anchorCents * MAX_MOVE_PERCENT) / 100);
  let target = marketIsLower ? Math.ceil(twiceMarket / 2) : Math.floor(twiceMarket / 2);
  let capped = false;
  if (target < anchorCents - maxMove) {
    target = anchorCents - maxMove;
    capped = true;
  } else if (target > anchorCents + maxMove) {
    target = anchorCents + maxMove;
    capped = true;
  }

  // 2. A whole euro, rounded toward the current price: never past the cap, never past the market.
  if (target < currentCents) target = Math.min(roundUpToClean(target), currentCents);
  else if (target > currentCents) target = Math.max(roundDownToClean(target), currentCents);

  // 3. The floor. A decrease stops at the lowest clean price at or above it.
  const lowest = lowestCleanPriceAtOrAbove(floorCents);
  let floorHeld = false;
  if (twiceMarket < 2 * floorCents && marketIsLower && target <= lowest) {
    floorHeld = true;
    target = Math.min(lowest, currentCents);
  }
  if (target < floorCents) {
    // Unreachable with the steps above; kept so that a mistake can only ever keep the price.
    floorHeld = true;
    target = currentCents;
  }

  const result = { newPriceCents: target, marketPriceCents: market, floorHeld, capped: capped && !floorHeld };
  const from = formatEuro(currentCents);
  const to = formatEuro(target);

  if (floorHeld) {
    return {
      ...result,
      reason:
        target < currentCents
          ? `${FLOOR_HELD_PHRASE}: ${seen}, below your floor. Lowered from ${from} to ${to}, the lowest clean price at or above the floor, and no further.`
          : `${FLOOR_HELD_PHRASE}: ${seen}, below your floor. The price stays at ${to} and goes no lower.`,
    };
  }
  if (target === currentCents) {
    if (result.capped) {
      return {
        ...result,
        reason: `No further change today: ${seen}, and the price already moved the ${MAX_MOVE_PERCENT}% allowed in one day. The next step comes with tomorrow's run.`,
      };
    }
    return { ...result, reason: `No change: ${seen}, and ${to} is already the closest whole-euro price.` };
  }
  const verb = target < currentCents ? "Lowered" : "Raised";
  if (result.capped) {
    return {
      ...result,
      reason:
        `${verb} from ${from} to ${to}: ${seen}, and a price moves at most ${MAX_MOVE_PERCENT}% a day.` +
        (market < floorCents ? " Your floor will stop the decrease before it reaches that market price." : ""),
    };
  }
  return { ...result, reason: `${verb} from ${from} to ${to} to match the market: ${seen}.` };
}
