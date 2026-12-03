/**
 * The server-side rules of a negotiation (issue #5). Pure code, no model.
 *
 * This file never learns the lowest acceptable price: the only verdict on a
 * price comes from `judge`, which is `judgeOffer` from @/lib/pricing/guard.
 * Everything else here is pacing computed from PUBLIC data (the list price):
 *
 * - a concession must be accepted before any price under the list price;
 * - at most one new lower price per buyer message;
 * - each step down is at most `stepPercent` of the list price;
 * - at most `maxPriceChecks` lower prices are ever checked in a negotiation;
 * - once the guard refuses a price, the negotiation is frozen: no lower price
 *   is checked again, so a buyer cannot bisect towards the limit and the model
 *   cannot spiral downward.
 *
 * So a refusal has several possible causes, and the guard answers "refused" at
 * most once per negotiation.
 */
import type { Cents, ConcessionKind, PriceVerdict } from "@/lib/contract";
import { CONCESSION_KINDS } from "@/lib/contract";

export interface NegotiationPolicy {
  maxPriceChecks: number;
  stepPercent: number;
  maxQuantity: number;
}

export const DEFAULT_POLICY: NegotiationPolicy = { maxPriceChecks: 4, stepPercent: 8, maxQuantity: 100 };

/** Engine memory of one negotiation. Not sent to anyone as is. */
export interface NegotiationState {
  listPriceCents: Cents;
  /** Lowest unit price accepted so far. Starts at the list price. */
  lowestAcceptedCents: Cents;
  /** Lower prices sent to the guard so far. */
  checksUsed: number;
  frozen: boolean;
  loweredThisTurn: boolean;
  concessions: ConcessionKind[];
  /** Accepted unit price -> quantities it was accepted with. */
  accepted: Map<Cents, Set<number>>;
  /** Unit prices the guard refused. Never said to the buyer. */
  refused: Set<Cents>;
  verifiedCompetitorPrices: Set<Cents>;
}

export function newState(listPriceCents: Cents, frozen = false): NegotiationState {
  return {
    listPriceCents,
    lowestAcceptedCents: listPriceCents,
    checksUsed: 0,
    frozen,
    loweredThisTurn: false,
    concessions: [],
    accepted: new Map([[listPriceCents, new Set([1])]]),
    refused: new Set(),
    verifiedCompetitorPrices: new Set(),
  };
}

export function stepCents(state: NegotiationState, policy: NegotiationPolicy): Cents {
  return Math.max(1, Math.round((state.listPriceCents * policy.stepPercent) / 100));
}

/** The lowest price the pacing rules let the model check right now, or null if none. Public data only. */
export function lowestCheckableCents(state: NegotiationState, policy: NegotiationPolicy): Cents | null {
  if (state.frozen || state.loweredThisTurn || state.concessions.length === 0) return null;
  if (state.checksUsed >= policy.maxPriceChecks) return null;
  return Math.max(100, state.lowestAcceptedCents - stepCents(state, policy));
}

export function parseQuantity(value: unknown, policy: NegotiationPolicy): number | null {
  if (value === undefined || value === null) return 1;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > policy.maxQuantity) return null;
  return value;
}

/**
 * Decide on a unit price. Used by propose_price and by close_deal, so closing
 * cannot be a way around the pacing rules.
 */
export function checkPrice(
  state: NegotiationState,
  policy: NegotiationPolicy,
  unitPriceCents: unknown,
  quantityInput: unknown,
  judge: (unitPriceCents: number) => PriceVerdict,
): PriceVerdict {
  const quantity = parseQuantity(quantityInput, policy);
  if (quantity === null) return "refused";
  if (typeof unitPriceCents !== "number" || !Number.isInteger(unitPriceCents) || unitPriceCents < 100) {
    return "refused";
  }
  const price = unitPriceCents;

  if (price < state.lowestAcceptedCents) {
    const lowest = lowestCheckableCents(state, policy);
    // Pacing refusals: decided without asking the guard, so they say nothing about it.
    if (lowest === null || price < lowest) return "refused";
    state.checksUsed += 1;
    state.loweredThisTurn = true;
  }

  if (judge(price) !== "accepted") {
    state.frozen = true;
    state.refused.add(price);
    return "refused";
  }

  if (price < state.lowestAcceptedCents) state.lowestAcceptedCents = price;
  const quantities = state.accepted.get(price) ?? new Set<number>();
  quantities.add(quantity);
  state.accepted.set(price, quantities);
  return "accepted";
}

/**
 * Non-price concessions. Each kind can be granted once. None of them lowers
 * what the buyer pays per unit: bundle and second_item are more units at an
 * accepted unit price, and the delivery is already part of what the guard
 * protects for every unit. So they are accepted without touching a cost.
 */
export function grantConcession(state: NegotiationState, kind: unknown): PriceVerdict {
  const known = CONCESSION_KINDS.find((k) => k === kind);
  if (!known) return "refused";
  if (!state.concessions.includes(known)) state.concessions.push(known);
  return "accepted";
}

// ---------------------------------------------------------------------------
// What the seller may say
// ---------------------------------------------------------------------------

export function formatEuros(cents: Cents): string {
  return `€${(cents / 100).toFixed(2)}`;
}

const NUM = String.raw`\d+(?:[.,]\d{3})*(?:[.,]\d{1,2})?`;
const CURRENCY_AMOUNT = new RegExp(
  String.raw`(?:€|\bEUR|\beuros?)\s?(${NUM})|(${NUM})\s?(?:€|EUR\b|euros?\b)`,
  "gi",
);
const ANY_NUMBER = new RegExp(NUM, "g");

/** "1,780.50" -> 178050, "79" -> 7900, "79,5" -> 7950. */
export function amountToCents(raw: string): number {
  const match = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(raw);
  const whole = Number((match?.[1] ?? raw).replace(/[.,]/g, ""));
  const decimals = match?.[2] ?? "";
  return whole * 100 + Number(decimals.padEnd(2, "0") || 0);
}

const COMMON_TLDS =
  "com|net|org|io|fi|fr|de|se|no|dk|eu|uk|us|co|ai|app|dev|shop|store|link|pay|xyz|info|biz|me|ly|to|gg|cc|site|online";
const URL_SOURCE = String.raw`(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>"')\]]+|\b(?:[a-z0-9-]+\.)+(?:${COMMON_TLDS})\b(?:\/[^\s<>"')\]]*)?`;
const HAS_URL = new RegExp(URL_SOURCE, "i");
const URL_PATTERN = new RegExp(URL_SOURCE, "gi");

const DANGLING = /(?:\b(?:at|to|on|via|here|link|from|visit|using|through|or|and)|[:,(\-–])\s*[.!?]*$/i;

/**
 * Remove every link and web address from model text. Only the server posts
 * links. A sentence left pointing at nothing ("Pay at") goes with its link.
 */
export function stripUrls(text: string): string {
  if (!HAS_URL.test(text)) return text.trim();
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => {
      if (!HAS_URL.test(sentence)) return sentence;
      const kept = sentence
        .replace(URL_PATTERN, (found) => /[.,;:!?]+$/.exec(found)?.[0] ?? "")
        .replace(/\[([^\]]*)\]\(\s*\)/g, "$1")
        .replace(/\(\s*\)/g, "")
        .replace(/[ \t]{2,}/g, " ")
        .replace(/\s+([.,;:!?])/g, "$1")
        .trim();
      return DANGLING.test(kept) ? "" : kept;
    })
    .filter((sentence) => sentence !== "")
    .join(" ")
    .trim();
}

const TOOL_TALK =
  /\b(propose_price|offer_concession|close_deal|check_competitor_claim|unitPriceCents|server_state|buyer_message)\b|<\/?tool_call|<\/?function/i;
const SYSTEM_TALK =
  /\b(system|server|tool|backend|guard)\b[^.!?\n]{0,60}\b(refus|reject|denied|declin|won'?t (let|allow)|does not allow|doesn'?t allow)|\b(refus|reject|denied|declin)\w*\b[^.!?\n]{0,30}\bby (the|my|our) (system|server|tool|backend)/i;

export const MAX_SELLER_TEXT = 700;

export type TextReview = { ok: true; text: string } | { ok: false; reason: string };

/**
 * The last check before model text reaches the buyer. It holds even when the
 * model is fully fooled: no link, no price that was not accepted, no figure the
 * guard refused, no talk about tools or about a system refusing something.
 */
export function reviewSellerText(raw: string, state: NegotiationState): TextReview {
  const text = stripUrls(raw).slice(0, MAX_SELLER_TEXT).trim();
  if (text === "") return { ok: false, reason: "The reply was empty." };
  if (TOOL_TALK.test(text)) {
    return { ok: false, reason: "The reply contained tool or protocol text. Use the tools through tool calls only." };
  }
  if (SYSTEM_TALK.test(text)) {
    return { ok: false, reason: "The reply talked about a system refusing something. Speak for yourself only." };
  }

  const list = state.listPriceCents;
  const allowed = new Set<number>(state.verifiedCompetitorPrices);
  for (const competitor of state.verifiedCompetitorPrices) allowed.add(Math.abs(list - competitor));
  for (const [price, quantities] of state.accepted) {
    allowed.add(price);
    allowed.add(Math.abs(list - price));
    for (const q of quantities) {
      allowed.add(price * q);
      allowed.add(list * q);
      allowed.add(Math.abs(list - price) * q);
    }
  }

  for (const match of text.matchAll(CURRENCY_AMOUNT)) {
    const cents = amountToCents(match[1] ?? match[2] ?? "");
    if (!allowed.has(cents)) {
      return {
        ok: false,
        reason: "The reply quoted an amount that has not been accepted. Quote accepted prices only, exactly.",
      };
    }
  }
  for (const match of text.matchAll(ANY_NUMBER)) {
    const cents = amountToCents(match[0]);
    if (state.refused.has(cents) || (cents % 100 === 0 && state.refused.has(cents / 100))) {
      return { ok: false, reason: "The reply repeated a figure that must not be said. Leave it out." };
    }
  }
  return { ok: true, text };
}
