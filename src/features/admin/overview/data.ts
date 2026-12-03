/**
 * OWNER: issue #4 follow-up (merchant overview dashboard).
 *
 * Static demo data for /admin/overview, matching the validated design (v3).
 * Logged in FAKES.md: to make it real, read the latest report from
 * @/features/daily-pricing and the negotiations from the database.
 */

export type Tone = "lowered" | "raised" | "held";

export interface PriceChange {
  id: string;
  tone: Tone;
  product: string;
  eyebrow: string;
  from: string;
  to: string;
  marginPerSale: string;
  marketMedian: string;
  floor: string;
  why: string;
  sources: { site: string; price: string; url: string }[];
}

export type Verdict = "ok" | "no" | "nt";

export interface Negotiation {
  id: string;
  buyer: string;
  buyerDetail?: string;
  product: string;
  listPrice?: string;
  closedPrice?: string;
  paid: boolean;
  eyebrow: string;
  title: string;
  subtitle: string;
  revenue: string;
  why: string;
  moments: { text: string; verdict: Verdict; label: string; link?: boolean }[];
}

export const TONE_COLOR: Record<Tone, string> = {
  lowered: "#828FFF",
  raised: "#4CB782",
  held: "#F2C94C",
};

export const TONE_LABEL: Record<Tone, string> = {
  lowered: "↓ Lowered",
  raised: "↑ Raised",
  held: "= At floor",
};

export const PRICE_CHANGES: PriceChange[] = [
  {
    id: "merino",
    tone: "lowered",
    product: "Merino base layer",
    eyebrow: "Price lowered · 07:00",
    from: "€89",
    to: "€85",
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
];

export const NEGOTIATIONS: Negotiation[] = [
  {
    id: "neg-12",
    buyer: "Agent",
    buyerDetail: "Instinct",
    product: "Merino ×2",
    listPrice: "€89",
    closedPrice: "€82",
    paid: true,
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
    paid: true,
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
    paid: false,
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
];

export const BUYER_TRENDS: [string, string][] = [
  ["Bundle requests", "3"],
  ["Agent buyers", "38%"],
  ["Top ask", "Parka in blue"],
];

export const ACTIVITY: [string, string, string][] = [
  ["07:00", "checked", "9 competitors"],
  ["07:00", "priced", "Merino €85"],
  ["07:00", "held", "Boots at floor"],
  ["10:42", "closed", "Merino ×2 €82"],
  ["10:42", "paid", "via Creem"],
];

/** 14 days, Nov 20 to today. */
export const PRICE_SERIES = {
  market: [88, 88, 88, 87, 87, 86, 86, 86, 85, 85, 85, 84, 84, 84],
  yours: [89, 89, 89, 89, 89, 89, 89, 89, 89, 89, 89, 89, 89, 85],
};

/** Negotiation revenue per day, Thursday to Wednesday (total €612). */
export const REVENUE_BARS = {
  values: [64, 0, 159, 105, 0, 120, 164],
  days: ["T", "F", "S", "S", "M", "T", "W"],
};
