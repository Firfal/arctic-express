/**
 * OWNER: issue #4 follow-up (merchant overview dashboard).
 *
 * The shape the overview page renders (`OverviewData`), built on the server by
 * ./load.ts from the database, and the sample used for any part the database
 * cannot fill yet (no market data, no negotiation). Logged in FAKES.md.
 * Pure types and constants: safe in the browser.
 */

export type Tone = "lowered" | "raised" | "held" | "unchanged";

export interface PriceChange {
  id: string;
  tone: Tone;
  product: string;
  eyebrow: string;
  from: string;
  to: string;
  /** "−€4", "+€20", "" when the price did not move. */
  delta: string;
  marginPerSale: string;
  marketMedian: string;
  floor: string;
  why: string;
  sources: { site: string; price: string; url: string }[];
}

export type Verdict = "ok" | "no" | "nt";
export type NegotiationState = "paid" | "agreed" | "open" | "closed";

export interface Negotiation {
  id: string;
  buyer: string;
  buyerDetail?: string;
  product: string;
  listPrice?: string;
  closedPrice?: string;
  state: NegotiationState;
  eyebrow: string;
  title: string;
  subtitle: string;
  revenue: string;
  why: string;
  moments: { text: string; verdict: Verdict; label: string; link?: boolean }[];
}

/** A closed deal, for the revenue tile: how many whole days ago, and the total in cents. */
export interface DealPoint {
  ageDays: number;
  cents: number;
}

/** The store's profile and settings, for the store window. Nothing secret. */
export interface StoreInfo {
  url: string;
  productCount: number;
  currency: string;
  timeZone: string;
  /** The daily pricing rule in one sentence (#3). */
  rule: string;
  /** "live" once a run has brought back competitor prices. */
  keenable: "live" | "waiting";
  creem: "test" | "live" | "off";
  /** The model behind the seller agent. */
  sellerModel: string;
}

export interface OverviewData {
  storeName: string;
  store: StoreInfo;
  /** "Thursday 3 December", in the store's time zone. */
  dateLabel: string;
  /** "07:00", or null before the first run. */
  lastRunLabel: string | null;
  competitorsChecked: number;
  productsChecked: number;
  changes: PriceChange[];
  negotiations: Negotiation[];
  deals: DealPoint[];
  /** Euros per day, oldest first, the last one is today. */
  revenueBars: { values: number[]; days: string[] };
  /** Euros. Null when there is nothing to draw. */
  priceSeries: { product: string; startLabel: string; market: number[]; yours: number[] } | null;
  buyerTrends: [string, string][];
  activity: [string, string, string][];
  /** Which parts come from the sample below instead of the database. */
  sample: { pricing: boolean; negotiations: boolean };
}

export const TONE_COLOR: Record<Tone, string> = {
  lowered: "#828FFF",
  raised: "#4CB782",
  held: "#F2C94C",
  unchanged: "#8A8F98",
};

export const TONE_LABEL: Record<Tone, string> = {
  lowered: "↓ Lowered",
  raised: "↑ Raised",
  held: "= At floor",
  unchanged: "· Unchanged",
};

export const STATE_LABEL: Record<NegotiationState, string> = {
  paid: "Paid",
  agreed: "Agreed",
  open: "Open",
  closed: "Closed",
};

export const STATE_COLOR: Record<NegotiationState, string> = {
  paid: "#4CB782",
  agreed: "#828FFF",
  open: "#F2C94C",
  closed: "#62666D",
};

// ---------------------------------------------------------------------------
// Sample (design v3). Used part by part when the database has nothing yet.
// ---------------------------------------------------------------------------

export const SAMPLE_PRICING: Pick<
  OverviewData,
  "lastRunLabel" | "competitorsChecked" | "productsChecked" | "changes" | "priceSeries"
> = {
  lastRunLabel: "07:00",
  competitorsChecked: 9,
  productsChecked: 3,
  changes: [
    {
      id: "merino",
      tone: "lowered",
      product: "Merino base layer",
      eyebrow: "Price lowered · 07:00",
      from: "€89",
      to: "€85",
      delta: "−€4",
      marginPerSale: "€47",
      marketMedian: "€84",
      floor: "€53",
      why: "6% above the market median. Buyers accepted €85 on average this week.",
      sources: [
        { site: "nordicgear.com", price: "€79", url: "https://nordicgear.com" },
        { site: "polarsupply.com", price: "€84", url: "https://polarsupply.com" },
        { site: "trailhouse.com", price: "€92", url: "https://trailhouse.com" },
      ],
    },
    {
      id: "boots",
      tone: "held",
      product: "Winter boots",
      eyebrow: "Held at floor · 07:00",
      from: "€159",
      to: "€105",
      delta: "−€54",
      marginPerSale: "€25",
      marketMedian: "€99",
      floor: "€105",
      why: "Market median is below your floor. Held at €105, your minimum.",
      sources: [
        { site: "alpinestore.com", price: "€95", url: "https://alpinestore.com" },
        { site: "frostline.com", price: "€99", url: "https://frostline.com" },
        { site: "northtrail.com", price: "€104", url: "https://northtrail.com" },
      ],
    },
    {
      id: "parka",
      tone: "raised",
      product: "Arctic down parka",
      eyebrow: "Price raised · 07:00",
      from: "€349",
      to: "€369",
      delta: "+€20",
      marginPerSale: "€209",
      marketMedian: "€389",
      floor: "€220",
      why: "€30 under the cheapest competitor. Raised to €369, still €10 below it.",
      sources: [
        { site: "polarsupply.com", price: "€379", url: "https://polarsupply.com" },
        { site: "arcticwear.com", price: "€389", url: "https://arcticwear.com" },
        { site: "trailhouse.com", price: "€399", url: "https://trailhouse.com" },
      ],
    },
  ],
  priceSeries: {
    product: "Merino",
    startLabel: "Nov 20",
    market: [88, 88, 88, 87, 87, 86, 86, 86, 85, 85, 85, 84, 84, 84],
    yours: [89, 89, 89, 89, 89, 89, 89, 89, 89, 89, 89, 89, 89, 85],
  },
};

export const SAMPLE_NEGOTIATIONS: Pick<
  OverviewData,
  "negotiations" | "deals" | "revenueBars" | "buyerTrends" | "activity"
> = {
  negotiations: [
    {
      id: "neg-12",
      buyer: "Agent",
      buyerDetail: "Instinct",
      product: "Merino ×2",
      listPrice: "€89",
      closedPrice: "€82",
      state: "paid",
      eyebrow: "Negotiation · 10:41",
      title: "Agent · Instinct",
      subtitle: "Merino base layer ×2",
      revenue: "€164",
      why: 'Free shipping first. The "€69 elsewhere" claim was false (€79). €78 refused, closed at €82.',
      moments: [
        { text: "Free shipping offered", verdict: "ok", label: "accepted" },
        { text: 'Claim "€69 elsewhere" · nordicgear €79', verdict: "nt", label: "false", link: true },
        { text: "Offer €78", verdict: "no", label: "refused" },
        { text: "Deal €82 ×2 · Creem", verdict: "ok", label: "paid" },
      ],
    },
    {
      id: "neg-11",
      buyer: "Human",
      product: "Parka ×1",
      listPrice: "€369",
      closedPrice: "€359",
      state: "paid",
      eyebrow: "Negotiation · 09:15",
      title: "Human buyer",
      subtitle: "Arctic down parka ×1",
      revenue: "€359",
      why: "Asked for blue, not in stock. Bundle offered first, then €10 off.",
      moments: [
        { text: "Asked for the parka in blue", verdict: "nt", label: "noted" },
        { text: "Bundle offered", verdict: "nt", label: "declined" },
        { text: "Offer €359", verdict: "ok", label: "accepted" },
        { text: "Deal €359 · Creem", verdict: "ok", label: "paid" },
      ],
    },
    {
      id: "neg-10",
      buyer: "Human",
      product: "Boots ×1",
      state: "closed",
      eyebrow: "Negotiation · yesterday",
      title: "Human buyer",
      subtitle: "Winter boots ×1",
      revenue: "€0",
      why: "Buyer asked €90. Refused by the price guard. Free shipping offered, buyer left.",
      moments: [
        { text: "Free shipping offered", verdict: "nt", label: "declined" },
        { text: "Offer €90", verdict: "no", label: "refused" },
        { text: "Buyer left", verdict: "nt", label: "closed" },
      ],
    },
  ],
  // €612 over the last 7 days (the bars below), €768 more earlier this month.
  deals: [
    { ageDays: 0, cents: 16400 },
    { ageDays: 1, cents: 12000 },
    { ageDays: 3, cents: 10500 },
    { ageDays: 4, cents: 15900 },
    { ageDays: 6, cents: 6400 },
    { ageDays: 9, cents: 22000 },
    { ageDays: 13, cents: 35900 },
    { ageDays: 21, cents: 18900 },
  ],
  revenueBars: {
    values: [64, 0, 159, 105, 0, 120, 164],
    days: ["T", "F", "S", "S", "M", "T", "W"],
  },
  buyerTrends: [
    ["Bundle requests", "3"],
    ["Agent buyers", "38%"],
    ["Top ask", "Parka in blue"],
  ],
  activity: [
    ["07:00", "checked", "9 competitors"],
    ["07:00", "priced", "Merino €85"],
    ["07:00", "held", "Boots at floor"],
    ["10:42", "closed", "Merino ×2 €82"],
    ["10:42", "paid", "via Creem"],
  ],
};
