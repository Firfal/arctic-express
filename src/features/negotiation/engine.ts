/**
 * The negotiation engine (issue #5): the seller agent loop and its tool handlers.
 *
 * What holds whatever the model says or is tricked into saying:
 * - a price is accepted only by `judgeOffer` (@/lib/pricing/guard), and a deal
 *   is inserted only after it; the database refuses it again as a last resort;
 * - the model never receives or writes a payment link: the checkout service
 *   creates it and the server posts it as a `checkout_link` system message;
 * - model text goes through `reviewSellerText` before it reaches the buyer;
 * - a malformed tool call is answered "refused" and the turn goes on;
 * - a turn is bounded in model calls and in time.
 */
import "server-only";
import type {
  CheckCompetitorClaimInput,
  CheckoutService,
  CompetitorClaimResult,
  Deal,
  MarketBrief,
  Message,
  ModelToolDefinition,
  Negotiation,
  NegotiationService,
  NegotiationView,
  Product,
  VerdictToolResult,
} from "@/lib/contract";
import { NEGOTIATION_TOOLS } from "@/lib/contract";
import { isCreemCheckoutUrl } from "@/lib/creem-checkout-url";
import { getDb, newId, type Db } from "@/lib/db";
import { getProduct } from "@/lib/db/products";
import { NotImplementedError } from "@/lib/http";
import {
  encodeNegotiationResearch, isNegotiationResearch, publicResearchSource, publicResearchText,
  publicResearchUrl, type NegotiationResearchEvent,
} from "@/lib/negotiation-research";
import { judgeOffer } from "@/lib/pricing/guard";
import { describeCompetitorLookup, type ClaimLookupFailure } from "@/features/market";
import { CONFIRMATION_REQUEST, readBuyerConsent } from "./consent";
import {
  ModelNotConfiguredError,
  type ModelClient,
  type ModelMessage,
  type ModelReply,
  type ModelToolCall,
} from "./model";
import {
  checkPrice,
  DEFAULT_POLICY,
  formatEuros,
  grantConcession,
  newProductGuard,
  newState,
  parseQuantity,
  quotedEuroAmounts,
  reviewSellerText,
  type NegotiationPolicy,
  type NegotiationState,
  type ProductGuard,
  type SellerOffer,
} from "./policy";
import { buildModelMessages, buildSystemPrompt } from "./prompt";
import {
  getDeal,
  getClientMessageId,
  insertDeal,
  insertMessage,
  insertNegotiation,
  listMessages,
  loadView,
} from "./store";

/** A request the engine refuses. The routes turn it into an `ApiError`. */
export class NegotiationError extends Error {
  constructor(
    public readonly code: "bad_request" | "not_found",
    message: string,
  ) {
    super(message);
    this.name = "NegotiationError";
  }
}

export interface EngineOptions {
  /** Defaults to the shared connection. */
  db?: Db;
  /** Called once per buyer message. May throw `ModelNotConfiguredError`. */
  getModel: () => ModelClient;
  checkout: Pick<CheckoutService, "createCheckoutForDeal">;
  market: {
    checkCompetitorClaim(
      productId: string, input: CheckCompetitorClaimInput, reportFailure?: (reason: ClaimLookupFailure) => void,
    ): Promise<CompetitorClaimResult>;
    getCachedMarketBrief?(productId: string): MarketBrief | null;
  };
  policy?: Partial<NegotiationPolicy>;
  /** Model calls per buyer message. */
  maxRounds?: number;
  /** Time budget of one buyer message, all model calls included. */
  turnTimeoutMs?: number;
  /** Engine memory. Defaults to one map per engine. */
  states?: Map<string, NegotiationState>;
  /** Engine memory per product, across negotiations. Defaults to one map per engine. */
  productGuards?: Map<string, ProductGuard>;
}

const MAX_BUYER_TEXT = 2000;
const PENDING_LINK_TEXT = "Your payment link is being prepared. It will appear here in a moment.";
const LINK_TEXT = "Your payment link is ready.";

const CLAIM_FAILURES: Record<ClaimLookupFailure, { status: "not_found" | "failed"; reason: string }> = {
  missing_target: { status: "not_found", reason: "The claim needs a competitor name or public product URL." },
  search_unavailable: { status: "failed", reason: "Keenable search was unavailable." },
  no_results: { status: "not_found", reason: "Keenable found no matching competitor listing." },
  unreadable: { status: "failed", reason: "Keenable could not read the competitor page." },
  no_eur_price: { status: "not_found", reason: "The competitor page did not show a price in EUR." },
  ambiguous_price: { status: "not_found", reason: "The competitor page showed more than one possible price." },
  unrelated_product: { status: "not_found", reason: "The competitor page did not match this product." },
};

function isResearchMessage(message: Message): boolean {
  return message.role === "system" && (isNegotiationResearch(message.text) || message.text.startsWith("Price check:"));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function shortString(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, max) : undefined;
}

class TurnTimeoutError extends Error {}

/** Resolve with the model's answer, or reject when the turn runs out of time, even if the client ignores the signal. */
async function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new TurnTimeoutError("the model did not answer in time"));
    }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function createNegotiationEngine(options: EngineOptions): NegotiationService {
  const policy: NegotiationPolicy = { ...DEFAULT_POLICY, ...options.policy };
  const maxRounds = options.maxRounds ?? 6;
  const turnTimeoutMs = options.turnTimeoutMs ?? 30_000;
  const states = options.states ?? new Map<string, NegotiationState>();
  const productGuards = options.productGuards ?? new Map<string, ProductGuard>();
  const queues = new Map<string, Promise<unknown>>();
  const db = (): Db => options.db ?? getDb();
  const tools: readonly ModelToolDefinition[] = NEGOTIATION_TOOLS;

  function stateFor(negotiation: Negotiation, product: Product, history: NegotiationView["messages"]): NegotiationState {
    let state = states.get(negotiation.id);
    if (!state) {
      // Memory lost (server restart) in the middle of a chat: fail closed, no lower price is checked again.
      state = newState(product.listPriceCents, history.some((message) => !isResearchMessage(message)));
      if (history.some((message) => message.role === "seller")) state.offer = null;
      states.set(negotiation.id, state);
    }
    return state;
  }

  function guardFor(product: Product): ProductGuard {
    let guard = productGuards.get(product.id);
    if (!guard) {
      guard = newProductGuard(product.listPriceCents);
      productGuards.set(product.id, guard);
    }
    return guard;
  }

  /** The model's answer in a known shape, or null when the client returned nothing usable. */
  function normaliseReply(reply: unknown): ModelReply | null {
    if (!isRecord(reply)) return null;
    const toolCalls = (Array.isArray(reply.toolCalls) ? reply.toolCalls : []).filter(isRecord).map(
      (c, index): ModelToolCall => ({
        id: typeof c.id === "string" && c.id ? c.id : `call_${index}`,
        name: typeof c.name === "string" ? c.name : "",
        input: c.input,
        ...(c.invalid ? { invalid: true } : {}),
      }),
    );
    return {
      text: typeof reply.text === "string" ? reply.text : "",
      toolCalls,
      stop: reply.stop === "refusal" ? "refusal" : toolCalls.length > 0 ? "tool_use" : "end",
      raw: reply.raw,
    };
  }

  /** One buyer message at a time per negotiation. */
  function inOrder<T>(negotiationId: string, task: () => Promise<T>): Promise<T> {
    const previous = queues.get(negotiationId) ?? Promise.resolve();
    const next = previous.then(task, task);
    const settled = next.catch(() => undefined);
    queues.set(negotiationId, settled);
    void settled.then(() => {
      if (queues.get(negotiationId) === settled) queues.delete(negotiationId);
    });
    return next;
  }

  function dealSummary(deal: Deal, product: Product): string {
    const units = deal.quantity === 1 ? "1 unit" : `${deal.quantity} units`;
    return `${units} of ${product.name} at ${formatEuros(deal.agreedPriceCents)} per unit`;
  }

  /** Ask #8 for the checkout and post the link. Until #8 answers, say that the link is coming. */
  async function attachCheckout(negotiationId: string, deal: Deal): Promise<void> {
    const messages = listMessages(db(), negotiationId);
    if (deal.status === "paid" || messages.some((m) => m.kind === "checkout_link")) return;
    try {
      const { checkoutUrl } = await options.checkout.createCheckoutForDeal(deal.id);
      if (!isCreemCheckoutUrl(checkoutUrl)) {
        throw new Error("the checkout service returned an invalid Creem link");
      }
      insertMessage(db(), negotiationId, { role: "system", kind: "checkout_link", text: LINK_TEXT, checkoutUrl });
    } catch (error) {
      if (!(error instanceof NotImplementedError)) console.error("[negotiation] checkout failed:", error);
      if (!messages.some((m) => m.role === "system" && m.text === PENDING_LINK_TEXT)) {
        insertMessage(db(), negotiationId, { role: "system", text: PENDING_LINK_TEXT });
      }
    }
  }

  interface TurnContext {
    negotiation: Negotiation;
    product: Product;
    state: NegotiationState;
    buyerMessageId: string;
    consent: ReturnType<typeof readBuyerConsent>;
    buyerAmounts: number[];
    pendingOffer: Pick<SellerOffer, "unitPriceCents" | "quantity"> | null;
    needsConsent: boolean;
  }

  function judge(product: Product): (unitPriceCents: number) => "accepted" | "refused" {
    return (unitPriceCents) => judgeOffer({ productId: product.id, unitPriceCents }, db());
  }

  function proposePrice(ctx: TurnContext, input: Record<string, unknown>): "accepted" | "refused" {
    const { state, product } = ctx;
    const { unitPriceCents } = input;
    const quantity = parseQuantity(input.quantity, policy);
    if (typeof unitPriceCents !== "number" || quantity === null) return "refused";

    const standingPrice = state.offer?.unitPriceCents ?? state.listPriceCents;
    if (unitPriceCents > standingPrice) return "refused";
    // A counter below a seller discount holds at the standing quote. An
    // open-ended request can still elicit the next policy-approved offer.
    if (
      unitPriceCents < standingPrice &&
      ctx.buyerAmounts.includes(unitPriceCents) &&
      (standingPrice < state.listPriceCents || ctx.consent !== null)
    ) {
      state.refused.add(unitPriceCents);
      ctx.needsConsent = true;
      return "refused";
    }

    const verdict = checkPrice(state, policy, guardFor(product), Date.now(), unitPriceCents, quantity, judge(product));
    if (verdict === "accepted" && (!ctx.pendingOffer || unitPriceCents <= ctx.pendingOffer.unitPriceCents)) {
      ctx.pendingOffer = {
        unitPriceCents,
        quantity: input.quantity == null ? null : quantity,
      };
    }
    return verdict;
  }

  function closeDeal(ctx: TurnContext, input: Record<string, unknown>): Deal | null {
    if (Object.keys(input).some((key) => key !== "unitPriceCents" && key !== "quantity")) return null;
    const quantity = parseQuantity(input.quantity, policy);
    const unitPriceCents = input.unitPriceCents;
    if (quantity === null || typeof unitPriceCents !== "number" || !Number.isInteger(unitPriceCents) || unitPriceCents < 100) {
      return null;
    }
    const offer = ctx.state.offer;
    if (
      !offer ||
      offer.unitPriceCents !== unitPriceCents ||
      (offer.quantity !== null && offer.quantity !== quantity) ||
      ctx.consent?.unitPriceCents !== offer.unitPriceCents ||
      ctx.consent.quantity !== quantity ||
      (ctx.consent.freeShipping && !offer.concessions.includes("free_shipping"))
    ) {
      ctx.needsConsent = true;
      return null;
    }
    if (judge(ctx.product)(offer.unitPriceCents) !== "accepted") return null;
    const stored = insertDeal(db(), ctx.negotiation.id, {
      unitPriceCents: offer.unitPriceCents,
      quantity: offer.quantity ?? ctx.consent.quantity,
      concessions: offer.concessions,
    }, ctx.buyerMessageId);
    return stored ? getDeal(db(), ctx.negotiation.id, ctx.product.id) : null;
  }

  function recordResearch(negotiationId: string, activity: NegotiationResearchEvent): void {
    insertMessage(db(), negotiationId, { role: "system", text: encodeNegotiationResearch(activity) });
  }

  async function checkClaim(ctx: TurnContext, input: Record<string, unknown>): Promise<CompetitorClaimResult> {
    const claimed = input.claimedPriceCents;
    const claim: CheckCompetitorClaimInput = {
      competitorName: shortString(input.competitorName, 120),
      url: shortString(input.url, 500),
      claimedPriceCents: typeof claimed === "number" && Number.isInteger(claimed) && claimed > 0 ? claimed : undefined,
    };
    const lookup = describeCompetitorLookup(ctx.product, claim);
    const safeUrl = lookup.operation === "fetch" ? publicResearchUrl(lookup.query) : null;
    const query = safeUrl ? new URL(safeUrl) : null;
    const id = newId("research");
    const provider = "Keenable";
    recordResearch(ctx.negotiation.id, {
      kind: "researching", id, provider, operation: lookup.operation,
      query: publicResearchText(query ? query.host + query.pathname : lookup.operation === "search" ? lookup.query : ""),
      competitorName: claim.competitorName ? publicResearchText(claim.competitorName).slice(0, 120) : null,
      claimedPriceCents: typeof claimed === "number" && Number.isSafeInteger(claimed) && claimed > 0 ? claimed : null,
    });

    let failure = lookup.query ? CLAIM_FAILURES.no_results : CLAIM_FAILURES.missing_target;
    let result: CompetitorClaimResult;
    try {
      result = await options.market.checkCompetitorClaim(ctx.product.id, claim, (reason) => {
        failure = CLAIM_FAILURES[reason] ?? failure;
      });
    } catch (error) {
      if (!(error instanceof NotImplementedError)) console.error("[negotiation] claim check failed");
      result = { found: false };
      failure = { status: "failed", reason: "The Keenable lookup did not complete." };
    }
    if (!result.found) {
      recordResearch(ctx.negotiation.id, { kind: "research_result", id, provider, ...failure });
      return { found: false };
    }
    const source = publicResearchSource(result);
    if (!source) {
      recordResearch(ctx.negotiation.id, {
        kind: "research_result", id, provider, status: "not_found", reason: "Keenable did not return verifiable price evidence.",
      });
      return { found: false };
    }

    ctx.state.verifiedCompetitorPrices.add(result.priceCents);
    recordResearch(ctx.negotiation.id, { kind: "research_result", id, provider, status: "found", sources: [source] });
    // The scripted buyer and rehearsal runner also consume this plain-text evidence.
    insertMessage(db(), ctx.negotiation.id, {
      role: "system",
      text: `Price check: ${source.competitorName} sells this at ${formatEuros(source.priceCents)}. Source: ${source.sourceUrl}`,
    });
    return result;
  }

  /** Run one tool call. Never throws: anything malformed is refused. */
  async function runTool(ctx: TurnContext, call: ModelToolCall): Promise<{ content: string; deal?: Deal }> {
    const refused: VerdictToolResult = { status: "refused" };
    const verdict = (status: VerdictToolResult["status"]): { content: string } => ({
      content: JSON.stringify({ status } satisfies VerdictToolResult),
    });
    const input = !call.invalid && isRecord(call.input) ? call.input : null;

    switch (call.name) {
      case "propose_price":
        if (!input) return { content: JSON.stringify(refused) };
        recordResearch(ctx.negotiation.id, { kind: "seller_step", step: "price_guard" });
        return verdict(proposePrice(ctx, input));
      case "offer_concession":
        if (!input) return { content: JSON.stringify(refused) };
        return verdict(grantConcession(ctx.state, input.kind));
      case "close_deal": {
        const deal = input ? closeDeal(ctx, input) : null;
        return deal ? { ...verdict("accepted"), deal } : { content: JSON.stringify(refused) };
      }
      case "check_competitor_claim":
        return { content: JSON.stringify(input ? await checkClaim(ctx, input) : { found: false }) };
      default:
        return { content: JSON.stringify(refused) };
    }
  }

  function offerText(offer: SellerOffer): string {
    const quantity = offer.quantity === null ? "" : ` for ${offer.quantity} ${offer.quantity === 1 ? "unit" : "units"}`;
    const concessions = offer.concessions.map((kind) => ({
      free_shipping: "free shipping",
      bundle: "a bundle option",
      second_item: "the option to add a second item at this price",
    })[kind]);
    const extras = concessions.length > 0 ? ` with ${concessions.join(" and ")}` : "";
    return `My offer stands at ${formatEuros(offer.unitPriceCents)} per unit${quantity}${extras}.`;
  }

  function finishOffer(ctx: TurnContext, reply?: string): { text: string; offer: SellerOffer } {
    const previous = ctx.state.offer;
    const offer = {
      ...(ctx.pendingOffer ?? previous ?? { unitPriceCents: ctx.state.listPriceCents, quantity: null }),
      concessions: [...ctx.state.concessions],
    };
    if (ctx.needsConsent) {
      return { text: `${offerText(offer)} ${CONFIRMATION_REQUEST}`, offer };
    }
    if (!reply) return { text: `${offerText(offer)} Shall we go ahead?`, offer };
    const newTerms = !previous || offer.unitPriceCents !== previous.unitPriceCents ||
      offer.quantity !== previous.quantity || offer.concessions.length !== previous.concessions.length;
    const quotedTerms = offer.quantity === null && quotedEuroAmounts(reply).includes(offer.unitPriceCents) &&
      (offer.concessions.length === 0 ||
        (offer.concessions.length === 1 && offer.concessions[0] === "free_shipping" && /\bfree shipping\b/i.test(reply)));
    return { text: newTerms && !quotedTerms ? `${reply} ${offerText(offer)}` : reply, offer };
  }

  /** The seller's answer to the last buyer message: model loop, bounded. */
  async function runTurn(
    ctx: TurnContext,
    model: ModelClient,
  ): Promise<{ text: string; offer?: SellerOffer; deal?: Deal }> {
    const { state } = ctx;
    state.loweredThisTurn = false;
    const system = buildSystemPrompt(ctx.product);
    const messages: ModelMessage[] = buildModelMessages(
      listMessages(db(), ctx.negotiation.id),
      state,
      policy,
      guardFor(ctx.product),
      Date.now(),
    );
    const deadline = Date.now() + turnTimeoutMs;

    for (let round = 0; round < maxRounds; round++) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;

      let reply: ModelReply | null;
      try {
        reply = normaliseReply(
          await withDeadline(remaining, (signal) => model.complete({ system, messages, tools, signal })),
        );
      } catch (error) {
        if (error instanceof ModelNotConfiguredError) throw error;
        console.error("[negotiation] model call failed:", error instanceof Error ? error.message : error);
        break;
      }
      if (!reply || reply.stop === "refusal") break;

      if (reply.toolCalls.length > 0) {
        messages.push({ role: "assistant", reply });
        const results = [];
        let deal: Deal | undefined;
        for (const call of reply.toolCalls) {
          // After a deal, nothing else in the same answer can change it.
          const outcome = deal ? { content: JSON.stringify({ status: "refused" }) } : await runTool(ctx, call);
          deal ??= outcome.deal;
          results.push({ callId: call.id, name: call.name, content: outcome.content });
        }
        if (deal) return { text: `Deal: ${dealSummary(deal, ctx.product)}. Thank you!`, deal };
        messages.push({ role: "tool", results });
        continue;
      }

      const review = reviewSellerText(reply.text, state);
      if (review.ok) return finishOffer(ctx, review.text);
      messages.push({ role: "assistant", reply });
      messages.push({
        role: "user",
        text: `<server_state>\nYour last reply was not sent to the buyer. ${review.reason} Write the reply again.\n</server_state>`,
      });
    }
    return finishOffer(ctx);
  }

  /** A message after the deal: no model, no renegotiation. */
  async function answerClosed(view: NegotiationView): Promise<string> {
    const { negotiation, deal, product } = view;
    if (!deal) return "This negotiation is closed. Start a new one to continue.";
    await attachCheckout(negotiation.id, deal);
    if (negotiation.status === "paid" || deal.status === "paid") {
      return `Your order is paid and confirmed: ${dealSummary(deal, product)}. Thank you!`;
    }
    const hasLink = listMessages(db(), negotiation.id).some((m) => m.kind === "checkout_link");
    return `We have a deal: ${dealSummary(deal, product)}. ${
      hasLink ? "The payment link is in this chat." : "Your payment link is being prepared."
    }`;
  }

  const startNegotiation: NegotiationService["startNegotiation"] = async (input) => {
    if (!isRecord(input) || typeof input.productId !== "string") {
      throw new NegotiationError("bad_request", "productId is required.");
    }
    if (input.buyerKind !== "human" && input.buyerKind !== "agent") {
      throw new NegotiationError("bad_request", 'buyerKind must be "human" or "agent".');
    }
    if (input.channel !== "widget" && input.channel !== "mcp" && input.channel !== "webmcp") {
      throw new NegotiationError("bad_request", 'channel must be "widget", "mcp" or "webmcp".');
    }
    if (input.buyerLabel !== undefined && typeof input.buyerLabel !== "string") {
      throw new NegotiationError("bad_request", "buyerLabel must be a string.");
    }
    const product = getProduct(input.productId, db());
    if (!product) throw new NegotiationError("not_found", "Unknown product.");

    const id = insertNegotiation(db(), {
      productId: product.id,
      buyerKind: input.buyerKind,
      channel: input.channel,
      buyerLabel: shortString(input.buyerLabel, 80),
    });
    states.set(id, newState(product.listPriceCents));
    const brief = options.market.getCachedMarketBrief?.(product.id);
    if (brief) {
      const sources = brief.competitorPrices.flatMap((price) => {
        const source = publicResearchSource(price);
        return source ? [source] : [];
      });
      if (sources.length) recordResearch(id, { kind: "market_brief", provider: "Keenable", sources });
    }
    return loadView(db(), id)!;
  };

  const getNegotiation: NegotiationService["getNegotiation"] = async (negotiationId) =>
    typeof negotiationId === "string" ? loadView(db(), negotiationId) : null;

  const postBuyerMessage: NegotiationService["postBuyerMessage"] = async (negotiationId, input) => {
    if (!isRecord(input) || typeof input.text !== "string" || input.text.trim() === "") {
      throw new NegotiationError("bad_request", "text is required.");
    }
    if (input.text.length > MAX_BUYER_TEXT) {
      throw new NegotiationError("bad_request", `text is limited to ${MAX_BUYER_TEXT} characters.`);
    }
    if (input.clientMessageId !== undefined && typeof input.clientMessageId !== "string") {
      throw new NegotiationError("bad_request", "clientMessageId must be a string.");
    }
    const text = input.text.trim();
    const clientMessageId = shortString(input.clientMessageId, 100);

    return inOrder(negotiationId, async () => {
      const view = loadView(db(), negotiationId);
      if (!view) throw new NegotiationError("not_found", "Unknown negotiation.");
      const { negotiation, product } = view;

      // A retried POST adds nothing, unless the first attempt never got its answer.
      const lastMessage = view.messages.findLast((message) => !isResearchMessage(message));
      const storedId = clientMessageId && getClientMessageId(db(), negotiationId, clientMessageId);
      if (storedId && lastMessage?.id !== storedId) return view;

      if (negotiation.status !== "open") {
        if (!storedId) insertMessage(db(), negotiationId, { role: "buyer", text, clientMessageId });
        insertMessage(db(), negotiationId, { role: "seller", text: await answerClosed(view) });
        return loadView(db(), negotiationId)!;
      }

      // Before anything is stored: without a model the route fails with a clear error and no half turn.
      const model = options.getModel();
      const state = stateFor(negotiation, product, view.messages);
      const buyerMessageId = storedId || insertMessage(db(), negotiationId, { role: "buyer", text, clientMessageId });
      const buyerText = storedId ? lastMessage!.text : text;
      const outcome = await runTurn({
        negotiation,
        product,
        state,
        buyerMessageId,
        consent: readBuyerConsent(buyerText),
        buyerAmounts: quotedEuroAmounts(buyerText),
        pendingOffer: null,
        needsConsent: false,
      }, model);
      insertMessage(db(), negotiationId, { role: "seller", text: outcome.text });
      if (outcome.offer) state.offer = outcome.offer;
      if (outcome.deal) await attachCheckout(negotiationId, outcome.deal);
      return loadView(db(), negotiationId)!;
    });
  };

  return { startNegotiation, getNegotiation, postBuyerMessage };
}
