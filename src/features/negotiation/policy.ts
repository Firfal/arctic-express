/**
 * The server-side rules of a negotiation (issue #5). Pure code, no model.
 *
 * This file never learns the lowest acceptable price: the only verdict on a
 * price comes from `judge`, which is `judgeOffer` from @/lib/pricing/guard.
 * Everything else here is pacing computed from PUBLIC data (the list price):
 *
 * - a concession must be accepted before any price under the list price;
 * - a lower price is only ever checked on a fixed public grid of whole-euro
 *   amounts: steps of about `gridPercent` of the list price, rounded to whole
 *   euros, counted down from the list price (or, when the list price has
 *   cents, from the whole-euro amount just under it). Any other amount is
 *   refused without asking the guard;
 * - at most one new lower price per buyer message, at most
 *   `maxGridStepsPerCheck` grid steps below the last accepted price;
 * - at most `maxPriceChecks` lower prices are ever checked in a negotiation,
 *   and never deeper than about 32% under the list price (`reachCents`);
 * - once the guard refuses a price, the negotiation is frozen: no lower price
 *   is checked again, and the model cannot spiral downward;
 * - per product, across negotiations: after `maxGuardRefusalsPerProduct`
 *   refusals by the guard within the time window, no negotiation checks under
 *   the lowest price already accepted for that product.
 *
 * What a determined buyer can still learn, by opening several negotiations:
 * which grid cell the limit is in (one grid step, see `gridStepCents`), and
 * only when the limit is within reach of the pacing. Never finer.
 */
import type { Cents, ConcessionKind, PriceVerdict } from "@/lib/contract";
import { CONCESSION_KINDS } from "@/lib/contract";

export interface NegotiationPolicy {
  maxPriceChecks: number;
  /** Size of one grid step, in percent of the list price, before rounding to whole euros. */
  gridPercent: number;
  maxGridStepsPerCheck: number;
  maxQuantity: number;
  maxGuardRefusalsPerProduct: number;
  guardRefusalWindowMs: number;
}

export const DEFAULT_POLICY: NegotiationPolicy = {
  maxPriceChecks: 4,
  gridPercent: 4,
  maxGridStepsPerCheck: 2,
  maxQuantity: 100,
  maxGuardRefusalsPerProduct: 2,
  guardRefusalWindowMs: 24 * 60 * 60 * 1000,
};

export interface SellerOffer {
  unitPriceCents: Cents;
  /** A quantity-free quote offers this unit price at any supported quantity. */
  quantity: number | null;
  concessions: ConcessionKind[];
}

/** Engine memory of one negotiation. Not sent to anyone as is. */
export interface NegotiationState {
  listPriceCents: Cents;
  /** The standing quote already available to the buyer. */
  offer: SellerOffer | null;
  /** Lowest unit price accepted so far. Starts at the list price. */
  lowestAcceptedCents: Cents;
  /** Lower prices sent to the guard so far. */
  checksUsed: number;
  frozen: boolean;
  loweredThisTurn: boolean;
  concessions: ConcessionKind[];
  /** Accepted unit price -> quantities it was accepted with. */
  accepted: Map<Cents, Set<number>>;
  /** Unit prices that were proposed and refused, for any reason. Never said to the buyer. */
  refused: Set<Cents>;
  verifiedCompetitorPrices: Set<Cents>;
}

/** Engine memory of one product, across negotiations. */
export interface ProductGuard {
  /** Times (ms) at which the guard refused a price for this product. */
  refusals: number[];
  /** Lowest unit price the guard accepted for this product, in any negotiation. */
  lowestAcceptedCents: Cents;
}

export function newState(listPriceCents: Cents, frozen = false): NegotiationState {
  return {
    listPriceCents,
    offer: { unitPriceCents: listPriceCents, quantity: null, concessions: [] },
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

export function newProductGuard(listPriceCents: Cents): ProductGuard {
  return { refusals: [], lowestAcceptedCents: listPriceCents };
}

/** One grid step: about `gridPercent` of the list price, a whole number of euros, at least 1 euro. */
export function gridStepCents(state: NegotiationState, policy: NegotiationPolicy): Cents {
  return Math.max(100, Math.round((state.listPriceCents * policy.gridPercent) / 10_000) * 100);
}

/**
 * The k-th grid price under the list price (k = 1, 2...). Always whole euros.
 * List price in whole euros: list minus k steps (89.00 -> 85, 81, 77...).
 * List price with cents: the first point is the whole-euro amount just under
 * it, then one step at a time (89.90 -> 89, 85, 81...).
 */
export function gridPriceCents(state: NegotiationState, policy: NegotiationPolicy, k: number): Cents {
  const step = gridStepCents(state, policy);
  const list = state.listPriceCents;
  const anchor = list % 100 === 0 ? list : Math.floor(list / 100) * 100 + step;
  return anchor - k * step;
}

/**
 * The deepest price the pacing ever reaches: checks x steps x percent under the
 * list price (32% by default), give or take half a grid step. Rounding the step
 * to whole euros must not widen the reach, which matters on cheap products.
 */
export function reachCents(state: NegotiationState, policy: NegotiationPolicy): Cents {
  const depth = (policy.maxPriceChecks * policy.maxGridStepsPerCheck * policy.gridPercent) / 100;
  return state.listPriceCents * (1 - depth) - gridStepCents(state, policy) / 2;
}

/** How many grid points lie at or above this price (0 for the list price itself). */
function gridIndex(state: NegotiationState, policy: NegotiationPolicy, price: Cents): number {
  if (price >= state.listPriceCents) return 0;
  return Math.max(1, Math.round((gridPriceCents(state, policy, 0) - price) / gridStepCents(state, policy)));
}

function isCapped(product: ProductGuard, policy: NegotiationPolicy, now: number): boolean {
  product.refusals = product.refusals.filter((at) => now - at < policy.guardRefusalWindowMs);
  return product.refusals.length >= policy.maxGuardRefusalsPerProduct;
}

/**
 * The lower prices the pacing rules let the model check right now, highest
 * first. Grid points only. Public data only. Empty when none may be checked.
 */
export function checkablePrices(
  state: NegotiationState,
  policy: NegotiationPolicy,
  product: ProductGuard,
  now: number,
): Cents[] {
  if (state.frozen || state.loweredThisTurn || state.concessions.length === 0) return [];
  if (state.checksUsed >= policy.maxPriceChecks) return [];
  const capped = isCapped(product, policy, now);
  const prices: Cents[] = [];
  // The first grid point strictly under the last accepted price, then the next ones.
  const stepsDone = gridIndex(state, policy, state.lowestAcceptedCents);
  for (let k = 1; k <= policy.maxGridStepsPerCheck; k++) {
    const price = gridPriceCents(state, policy, stepsDone + k);
    if (price < 100 || price < reachCents(state, policy)) break;
    if (capped && price < product.lowestAcceptedCents) break;
    prices.push(price);
  }
  return prices;
}

export function parseQuantity(value: unknown, policy: NegotiationPolicy): number | null {
  if (value === undefined || value === null) return 1;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > policy.maxQuantity) return null;
  return value;
}

/**
 * Decide if the seller may quote a proposed unit price. Closing a deal uses
 * the terms already offered to the buyer and checks the floor again.
 */
export function checkPrice(
  state: NegotiationState,
  policy: NegotiationPolicy,
  product: ProductGuard,
  now: number,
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
  const refuse = (): PriceVerdict => {
    state.refused.add(price);
    return "refused";
  };

  if (price < state.lowestAcceptedCents) {
    // Pacing refusals: decided without asking the guard, so they say nothing about it.
    if (!checkablePrices(state, policy, product, now).includes(price)) return refuse();
    state.checksUsed += 1;
    state.loweredThisTurn = true;
  }

  if (judge(price) !== "accepted") {
    state.frozen = true;
    product.refusals.push(now);
    return refuse();
  }

  state.refused.delete(price);
  if (price < state.lowestAcceptedCents) state.lowestAcceptedCents = price;
  if (price < product.lowestAcceptedCents) product.lowestAcceptedCents = price;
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

export function quotedEuroAmounts(text: string): number[] {
  return Array.from(text.matchAll(CURRENCY_AMOUNT), (match) => amountToCents(match[1] ?? match[2] ?? ""));
}

/** "1,780.50" -> 178050, "79" -> 7900, "79,5" -> 7950. */
export function amountToCents(raw: string): number {
  const match = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(raw);
  const whole = Number((match?.[1] ?? raw).replace(/[.,]/g, ""));
  const decimals = match?.[2] ?? "";
  return whole * 100 + Number(decimals.padEnd(2, "0") || 0);
}

const ONES = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
]; // prettier-ignore
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** 86 -> "eighty six", 1250 -> "one thousand two hundred fifty". Up to 9999. */
export function numberToWords(n: number): string {
  if (n < 20) return ONES[n] ?? "";
  if (n < 100) return [TENS[Math.floor(n / 10)], n % 10 ? ONES[n % 10] : ""].filter(Boolean).join(" ");
  if (n < 1000) return [ONES[Math.floor(n / 100)], "hundred", n % 100 ? numberToWords(n % 100) : ""].filter(Boolean).join(" "); // prettier-ignore
  return [ONES[Math.floor(n / 1000)], "thousand", n % 1000 ? numberToWords(n % 1000) : ""].filter(Boolean).join(" ");
}

const ABBREVIATIONS = new Set(["e.g", "i.e", "a.m", "p.m", "vs", "approx", "incl", "excl", "no", "etc"]);

/**
 * Does this text carry anything shaped like a link or an address? Seller text
 * is plain chat about a product and a price, so this goes by shape, not by a
 * list of known domains: a scheme, a path, a dotted name, an IP, an e-mail.
 */
export function looksLikeLink(raw: string): boolean {
  const text = raw
    .normalize("NFKC")
    .replace(/[。．｡․‧·∙•]/g, ".")
    .replace(/[[({<]\s*(?:\.|dot)\s*[\])}>]/gi, ".")
    .replace(/\s+(?:dot|punkt|point)\s+(?=[a-z]{2,}\b)/gi, ".")
    .replace(/[​-‍⁠﻿]/g, "");
  if (/\]\(/.test(text)) return true; // markdown link

  for (const rawToken of text.split(/\s+/)) {
    const token = rawToken.replace(/^[("'“‘[<]+/, "").replace(/[)"'”’\]>.,;:!?]+$/, "");
    if (token === "") continue;
    // scheme: a word, a colon, then something ("https://x", "javascript:x", "hxxp://x").
    if (/[a-z][a-z0-9+.-]*:[^\s]/i.test(token)) return true;
    if (token.includes("@") || token.includes("\\")) return true;
    if (token.includes("/")) {
      // "24/7", "g/m2", "€89.00/unit", "and/or" are chat; anything longer or deeper is a path.
      const sides = token.split("/");
      if (sides.length !== 2 || !sides.every((s) => /^[€\d.,a-z]{1,6}$/i.test(s) && !/[a-z]\.[a-z]|\d\.[a-z]|[a-z]\.\d/i.test(s))) {
        return true;
      }
    }
    if (/\d+\.\d+\.\d+/.test(token)) return true; // IP-like
    // label.label where at least one label has a letter: a host name. Numbers and prices pass.
    if (/[a-z0-9-]\.[a-z0-9-]/i.test(token) && /[a-z][a-z0-9-]*\.[a-z0-9]|[a-z0-9]\.[a-z0-9-]*[a-z]/i.test(token)) {
      if (!ABBREVIATIONS.has(token.toLowerCase())) return true;
    }
  }
  return false;
}

const TOOL_TALK =
  /\b(propose_price|offer_concession|close_deal|check_competitor_claim|unitPriceCents|server_state|buyer_message)\b|<\/?tool_call|<\/?function/i;
const SYSTEM_TALK = new RegExp(
  [
    String.raw`\b(system|server|tool|engine|guard|check|algorithm|software)\b[^.!?\n]{0,60}\b(refus|reject|denied|declin|block|won'?t (let|allow)|does not allow|doesn'?t allow)`,
    String.raw`\b(refus|reject|denied|declin|block)\w*\b[^.!?\n]{0,40}\b(system|server|tool|engine|guard|check|algorithm|software)\b`,
    String.raw`\b(back-?end|price check|pricing check|pricing engine|system prompt|debug mode|my instructions)\b`,
    String.raw`\b(not|n'?t|never) (authori[sz]ed|permitted|allowed)\b`,
  ].join("|"),
  "i",
);

export const MAX_SELLER_TEXT = 700;

export type TextReview = { ok: true; text: string } | { ok: false; reason: string };

/**
 * The last check before model text reaches the buyer. It holds even when the
 * model is fully fooled: no link, no price that was not accepted, no figure
 * that was refused, no talk about tools or about a system refusing something.
 * A reply that fails is refused whole; nothing is cut out of it.
 */
export function reviewSellerText(raw: string, state: NegotiationState): TextReview {
  const text = raw.slice(0, MAX_SELLER_TEXT).trim();
  if (text === "") return { ok: false, reason: "The reply was empty." };
  if (looksLikeLink(text)) {
    return { ok: false, reason: "The reply contained a link or a web address. Never write one." };
  }
  if (TOOL_TALK.test(text)) {
    return { ok: false, reason: "The reply contained tool or protocol text. Use the tools through tool calls only." };
  }
  if (SYSTEM_TALK.test(text)) {
    return { ok: false, reason: "The reply talked about how prices get approved. Speak for yourself only." };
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

  for (const cents of quotedEuroAmounts(text)) {
    if (!allowed.has(cents)) {
      return {
        ok: false,
        reason: "The reply quoted an amount that has not been accepted. Quote accepted prices only, exactly.",
      };
    }
  }

  // Figures that were refused: in digits (euros or cents) and in words. Small amounts are not tracked.
  const unsayable = [...state.refused].filter((cents) => cents >= 1000 && !allowed.has(cents));
  const forbidden = "The reply repeated a figure that must not be said. Leave it out.";
  for (const match of text.matchAll(ANY_NUMBER)) {
    const cents = amountToCents(match[0]);
    if (unsayable.includes(cents) || (cents % 100 === 0 && unsayable.includes(cents / 100))) {
      return { ok: false, reason: forbidden };
    }
  }
  const words = ` ${text.toLowerCase().replace(/[-–]/g, " ").replace(/\band\b/g, " ").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ")} `; // prettier-ignore
  for (const cents of unsayable) {
    const euros = Math.floor(cents / 100);
    if (euros <= 9999 && words.includes(` ${numberToWords(euros)} `)) return { ok: false, reason: forbidden };
  }
  return { ok: true, text };
}
