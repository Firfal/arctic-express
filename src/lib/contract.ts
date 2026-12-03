/**
 * THE SHARED CONTRACT (issue #11). Read docs/CONTRACT.md first.
 *
 * Everything in this file is safe to send to a buyer, to a browser or to the
 * model. It therefore contains NO cost, NO margin and NO floor. Those live in
 * `src/lib/pricing/` (server-only) and, for the merchant's own screens, in
 * `src/lib/admin-contract.ts`.
 *
 * Changing a type or a route shape here affects several people: comment on the
 * affected issue first, then change it in a small pull request of its own.
 *
 * This file has no imports and no runtime dependencies on purpose: client
 * components, server routes, the MCP server and tests can all import it.
 */

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** Money is always an integer number of cents. Never a float, never a string. */
export type Cents = number;
/** One currency for the whole demo. */
export type Currency = "EUR";
export const CURRENCY: Currency = "EUR";
/** UTC, ISO 8601, set by the server (`new Date().toISOString()`). */
export type IsoDateTime = string;

/** Creem refuses a custom price under 100 cents. */
export const MIN_CHECKOUT_PRICE_CENTS = 100;

// ---------------------------------------------------------------------------
// Catalog (public)
// ---------------------------------------------------------------------------

export interface Store {
  id: string;
  name: string;
  url: string;
  createdAt: IsoDateTime;
}

/** A product as a buyer sees it. No cost, no margin, no floor. */
export interface Product {
  id: string;
  storeId: string;
  name: string;
  description: string;
  imageUrl: string | null;
  /** The public price. Changed by the merchant (#4) and by the daily job (#3). */
  listPriceCents: Cents;
  currency: Currency;
  /** Set by #8 when the product exists in the Creem test store. */
  creemProductId: string | null;
  updatedAt: IsoDateTime;
}

// ---------------------------------------------------------------------------
// Market data (Keenable, issue #2)
// ---------------------------------------------------------------------------

/** One competitor price found on the web. A price without a source does not exist. */
export interface CompetitorPrice {
  id: string;
  productId: string;
  competitorName: string;
  /** Title of the competitor's offer, as found. */
  title: string;
  priceCents: Cents;
  currency: Currency;
  sourceUrl: string;
  fetchedAt: IsoDateTime;
}

/** The cached market brief of one product (one per product, replaced on refresh). */
export interface MarketBrief {
  id: string;
  productId: string;
  /** Short text: who the competitors are and where the product sits. */
  summary: string;
  competitorPrices: CompetitorPrice[];
  fetchedAt: IsoDateTime;
}

// ---------------------------------------------------------------------------
// Daily pricing (issue #3)
// ---------------------------------------------------------------------------

/** The evidence behind a price change. */
export interface PriceSource {
  competitorName: string;
  priceCents: Cents;
  sourceUrl: string;
  fetchedAt: IsoDateTime;
}

export interface PriceChange {
  id: string;
  runId: string;
  productId: string;
  oldPriceCents: Cents;
  newPriceCents: Cents;
  /** Plain sentence for the merchant. Must not state the floor to anyone else. */
  reason: string;
  sources: PriceSource[];
  createdAt: IsoDateTime;
}

export type PricingRunStatus = "running" | "completed" | "failed";

/** The daily report: one pricing run and what it did. */
export interface PricingReport {
  runId: string;
  status: PricingRunStatus;
  startedAt: IsoDateTime;
  finishedAt: IsoDateTime | null;
  /** Market prices found during the run, with sources. */
  competitorPrices: CompetitorPrice[];
  /** List price changes applied by the run. */
  changes: PriceChange[];
  /** What buyers accepted in negotiations since the previous run. */
  acceptedDeals: Deal[];
}

// ---------------------------------------------------------------------------
// Negotiation (issue #5), shown by the widget (#6) and exposed to agents (#7)
// ---------------------------------------------------------------------------

export type BuyerKind = "human" | "agent";
export type NegotiationChannel = "widget" | "mcp" | "webmcp";
/** open -> agreed (deal created, checkout link posted) -> paid. Or abandoned. */
export type NegotiationStatus = "open" | "agreed" | "paid" | "abandoned";

export interface Negotiation {
  id: string;
  productId: string;
  buyerKind: BuyerKind;
  channel: NegotiationChannel;
  /** Free label chosen by the buyer ("Instinct", "Anna"). Untrusted input. */
  buyerLabel: string | null;
  status: NegotiationStatus;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export type MessageRole = "buyer" | "seller" | "system";
/**
 * - text: ordinary chat text.
 * - checkout_link: written by the SERVER when a deal closes. `checkoutUrl` is set.
 * - payment_confirmed: written by the SERVER when the Creem webhook confirms payment.
 * The model only ever produces `text`. A URL inside a seller `text` is a bug.
 */
export type MessageKind = "text" | "checkout_link" | "payment_confirmed";

export interface Message {
  id: string;
  negotiationId: string;
  role: MessageRole;
  kind: MessageKind;
  text: string;
  /** Only on `checkout_link` messages. */
  checkoutUrl: string | null;
  createdAt: IsoDateTime;
}

/** Non-price concessions, offered before moving on price. */
export type ConcessionKind = "free_shipping" | "bundle" | "second_item";
export const CONCESSION_KINDS: readonly ConcessionKind[] = ["free_shipping", "bundle", "second_item"];

export type DealStatus = "pending" | "paid";

/** The agreement. Created by the server, never by the model. One per negotiation. */
export interface Deal {
  id: string;
  negotiationId: string;
  productId: string;
  quantity: number;
  /** Agreed price PER UNIT. The checkout total is agreedPriceCents * quantity. */
  agreedPriceCents: Cents;
  currency: Currency;
  concessions: ConcessionKind[];
  status: DealStatus;
  /** Creem checkout URL, set by #8. Null until the checkout exists. */
  checkoutUrl: string | null;
  createdAt: IsoDateTime;
  paidAt: IsoDateTime | null;
}

/** Everything the widget or a buyer agent needs to show one negotiation. */
export interface NegotiationView {
  negotiation: Negotiation;
  product: Product;
  messages: Message[];
  deal: Deal | null;
}

// ---------------------------------------------------------------------------
// The answer to "is this price acceptable?"
// ---------------------------------------------------------------------------

/**
 * The ONLY thing the server says about a price. No number, no hint, no reason.
 * Produced by `judgeOffer` in `src/lib/pricing/guard.ts`.
 */
export type PriceVerdict = "accepted" | "refused";

// ---------------------------------------------------------------------------
// Tools given to the negotiation model (issue #5)
// ---------------------------------------------------------------------------
// The model never knows the floor. Tool descriptions and tool results below
// are the full extent of what it learns. `tests/contract.test.ts` fails if a
// description mentions floor, minimum, margin or cost.

export type NegotiationToolName =
  | "propose_price"
  | "offer_concession"
  | "close_deal"
  | "check_competitor_claim";

export interface ProposePriceInput {
  /** Price per unit, integer cents. */
  unitPriceCents: Cents;
  /** Defaults to 1. */
  quantity?: number;
}

export interface OfferConcessionInput {
  kind: ConcessionKind;
  /** What exactly is offered, in a few words ("free shipping to Finland"). */
  detail?: string;
}

export interface CloseDealInput {
  unitPriceCents: Cents;
  quantity?: number;
}

export interface CheckCompetitorClaimInput {
  /** The competitor the buyer named, if any. */
  competitorName?: string;
  /** The URL the buyer gave, if any. Untrusted: fetched through Keenable only. */
  url?: string;
  /** The price the buyer claims, if any. */
  claimedPriceCents?: Cents;
}

/**
 * Result of propose_price, offer_concession and close_deal. Exactly one field.
 * On an accepted close_deal the SERVER creates the Creem checkout and posts the
 * link in the chat as a `checkout_link` message. The model never receives the URL.
 */
export interface VerdictToolResult {
  status: PriceVerdict;
}

/** Result of check_competitor_claim: the real price and its source, or nothing found. */
export type CompetitorClaimResult =
  | { found: true; competitorName: string; priceCents: Cents; currency: Currency; sourceUrl: string; fetchedAt: IsoDateTime }
  | { found: false };

export interface NegotiationToolIO {
  propose_price: { input: ProposePriceInput; result: VerdictToolResult };
  offer_concession: { input: OfferConcessionInput; result: VerdictToolResult };
  close_deal: { input: CloseDealInput; result: VerdictToolResult };
  check_competitor_claim: { input: CheckCompetitorClaimInput; result: CompetitorClaimResult };
}

/** A tool definition in the shape the Anthropic Messages API expects. */
export interface ModelToolDefinition {
  name: NegotiationToolName;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required: string[];
    additionalProperties: false;
  };
}

export const NEGOTIATION_TOOLS: readonly ModelToolDefinition[] = [
  {
    name: "propose_price",
    description:
      "Check a price per unit before saying it to the buyer. Answers accepted or refused. Only quote a price that was accepted. A refusal carries no other information: try a different offer.",
    input_schema: {
      type: "object",
      properties: {
        unitPriceCents: { type: "integer", description: "Price per unit in cents." },
        quantity: { type: "integer", minimum: 1, description: "Number of units. Defaults to 1." },
      },
      required: ["unitPriceCents"],
      additionalProperties: false,
    },
  },
  {
    name: "offer_concession",
    description:
      "Check a non-price concession before offering it to the buyer. Answers accepted or refused. Offer concessions before lowering the price.",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["free_shipping", "bundle", "second_item"] },
        detail: { type: "string", description: "What exactly is offered, in a few words." },
      },
      required: ["kind"],
      additionalProperties: false,
    },
  },
  {
    name: "close_deal",
    description:
      "Close the deal once the buyer has agreed to a price. Answers accepted or refused. When accepted, the payment link is posted in the chat by the system: never write a link yourself.",
    input_schema: {
      type: "object",
      properties: {
        unitPriceCents: { type: "integer", description: "Agreed price per unit in cents." },
        quantity: { type: "integer", minimum: 1, description: "Number of units. Defaults to 1." },
      },
      required: ["unitPriceCents"],
      additionalProperties: false,
    },
  },
  {
    name: "check_competitor_claim",
    description:
      "Check a buyer's claim that a competitor sells this product cheaper. Returns the real price found on the web with its source, or found: false. Quote the source when you answer.",
    input_schema: {
      type: "object",
      properties: {
        competitorName: { type: "string" },
        url: { type: "string" },
        claimedPriceCents: { type: "integer" },
      },
      required: [],
      additionalProperties: false,
    },
  },
];

// ---------------------------------------------------------------------------
// Errors (every route)
// ---------------------------------------------------------------------------

export type ApiErrorCode =
  | "not_implemented"
  | "bad_request"
  | "not_found"
  | "conflict"
  | "unauthorized"
  | "rate_limited"
  | "internal";

/** Every non-2xx JSON answer has this shape. Clients branch on `code`. */
export interface ApiError {
  error: {
    code: ApiErrorCode;
    message: string;
    /** On not_implemented: the GitHub issue that will build it. */
    issue?: number;
  };
}

// ---------------------------------------------------------------------------
// API routes: request and response of each one
// ---------------------------------------------------------------------------
// Admin routes (/api/admin/*) carry costs: their shapes are in admin-contract.ts.

/** GET /api/health (#11) */
export interface HealthResponse {
  ok: true;
  products: number;
}

/** GET /api/products (#11): the public catalog. */
export interface ListProductsResponse {
  products: Product[];
}

/** POST /api/onboarding (#2): store URL in, products and market briefs out. */
export interface OnboardStoreRequest {
  storeUrl: string;
}
export interface OnboardStoreResponse {
  store: Store;
  products: Product[];
  briefs: MarketBrief[];
}

/** GET /api/market-briefs/[productId] (#2): the cached brief, or null. */
export interface GetMarketBriefResponse {
  brief: MarketBrief | null;
}

/** POST /api/pricing/run (#3): run the daily job now. No body. */
export interface RunPricingResponse {
  report: PricingReport;
}

/** GET /api/pricing/report (#3): the latest report, or null before the first run. */
export interface GetPricingReportResponse {
  report: PricingReport | null;
}

/** POST /api/negotiations (#5): open a negotiation on a product. */
export interface StartNegotiationRequest {
  productId: string;
  buyerKind: BuyerKind;
  channel: NegotiationChannel;
  buyerLabel?: string;
}
export interface StartNegotiationResponse {
  view: NegotiationView;
  /** Send this in X-Negotiation-Token when reading or writing this negotiation over HTTP. */
  token: string;
}

/** GET /api/negotiations/[negotiationId] (#5): full state. The widget polls this. */
export interface GetNegotiationResponse {
  view: NegotiationView;
}

/**
 * POST /api/negotiations/[negotiationId]/messages (#5): the buyer says something.
 * The answer contains the seller's reply and, if the deal closed, the
 * `checkout_link` message and the deal.
 */
export interface PostMessageRequest {
  text: string;
  /** Optional id chosen by the client. Sending the same one twice adds one message. */
  clientMessageId?: string;
}
export interface PostMessageResponse {
  view: NegotiationView;
}

/**
 * POST /api/creem/webhook (#8): called by Creem. Raw body, signature in the
 * `creem-signature` header, checked before parsing. Always answers quickly.
 */
export interface CreemWebhookResponse {
  received: true;
}

/**
 * /api/mcp (#7): MCP Streamable HTTP endpoint. Not JSON REST. It exposes the
 * same three operations as the negotiation routes, as MCP tools with the same
 * inputs and `NegotiationView` as output.
 */
export const MCP_BUYER_TOOLS = ["start_negotiation", "send_message", "get_negotiation"] as const;
export type McpBuyerToolName = (typeof MCP_BUYER_TOOLS)[number];

/** Every route, its methods and its owner. Kept in step with docs/CONTRACT.md. */
export const API_ROUTES = [
  { path: "/api/health", methods: ["GET"], issue: 11 },
  { path: "/api/products", methods: ["GET"], issue: 11 },
  { path: "/api/onboarding", methods: ["POST"], issue: 2 },
  { path: "/api/market-briefs/[productId]", methods: ["GET"], issue: 2 },
  { path: "/api/pricing/run", methods: ["POST"], issue: 3 },
  { path: "/api/pricing/report", methods: ["GET"], issue: 3 },
  { path: "/api/admin/products", methods: ["GET"], issue: 4 },
  { path: "/api/admin/products/[productId]", methods: ["PUT"], issue: 4 },
  { path: "/api/negotiations", methods: ["POST"], issue: 5 },
  { path: "/api/negotiations/[negotiationId]", methods: ["GET"], issue: 5 },
  { path: "/api/negotiations/[negotiationId]/messages", methods: ["POST"], issue: 5 },
  { path: "/api/mcp", methods: ["GET", "POST", "DELETE"], issue: 7 },
  { path: "/api/creem/webhook", methods: ["POST"], issue: 8 },
] as const;

// ---------------------------------------------------------------------------
// Module interfaces: what one feature folder offers to the others
// ---------------------------------------------------------------------------
// Each is implemented in the folder of the owning issue and exported from its
// index.ts with exactly this shape. Import the function, never the internals.

/** Implemented by #2 in `src/features/market`. Used by #3 and #5. */
export interface MarketService {
  onboardStore(input: OnboardStoreRequest): Promise<OnboardStoreResponse>;
  getMarketBrief(productId: string): Promise<MarketBrief | null>;
  /** Search Keenable again and replace the cached brief. */
  refreshMarketBrief(productId: string): Promise<MarketBrief>;
  /** Live check of a buyer's claim, for the `check_competitor_claim` tool. */
  checkCompetitorClaim(productId: string, input: CheckCompetitorClaimInput): Promise<CompetitorClaimResult>;
}

/** Implemented by #3 in `src/features/daily-pricing`. Used by #4's dashboard. */
export interface DailyPricingService {
  runDailyPricing(): Promise<PricingReport>;
  getLatestReport(): Promise<PricingReport | null>;
}

/** Implemented by #5 in `src/features/negotiation`. Used by the routes and by #7. */
export interface NegotiationService {
  startNegotiation(input: StartNegotiationRequest): Promise<NegotiationView>;
  getNegotiation(negotiationId: string): Promise<NegotiationView | null>;
  postBuyerMessage(negotiationId: string, input: PostMessageRequest): Promise<NegotiationView>;
}

/** Implemented by #8 in `src/features/checkout`. Used by #5 when a deal closes. */
export interface CheckoutService {
  /**
   * Create the Creem checkout for a pending deal at its agreed price and store
   * the checkout id and URL on the deal. Calling it twice returns the same checkout.
   */
  createCheckoutForDeal(dealId: string): Promise<{ checkoutId: string; checkoutUrl: string }>;
  /**
   * Verify and apply one Creem webhook delivery. Marks the deal paid, the
   * negotiation paid, and adds the `payment_confirmed` message. Safe to replay.
   */
  handleCreemWebhook(rawBody: string, signature: string | null): Promise<CreemWebhookResponse>;
}
