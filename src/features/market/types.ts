import type { CompetitorPrice, MarketBrief, PriceSource } from "@/lib/contract";

export interface BriefProduct {
  id?: string;
  title: string;
  description: string;
  category?: string;
  seededCompetitorUrls?: readonly string[];
}

export interface PriceTrend {
  historicalPrice: PriceSource & { currency: "EUR" };
  windowDays: number;
  direction: "up" | "down" | "flat";
  percentChange: number;
}

export interface TrendProvider {
  getTrend(offer: CompetitorPrice): Promise<PriceTrend | null>;
}

export interface MarketListing extends CompetitorPrice {
  /** Every listing was read from its source page during this run. There is no other kind. */
  provenance: "live";
  trend: PriceTrend | null;
}

export interface UnreadableSource {
  sourceUrl: string | null;
  reason: "search_unavailable" | "no_results" | "unreadable" | "no_eur_price" | "ambiguous_price" | "unrelated_product";
}

export interface MarketBriefDetails extends MarketBrief {
  competitorPrices: MarketListing[];
  stats: { minCents: number; medianCents: number; maxCents: number; count: number; currency: "EUR" } | null;
  suggestedPriceRange: {
    lowCents: number;
    midCents: number;
    highCents: number;
    currency: "EUR";
    rationale: string;
    sourceUrls: string[];
  } | null;
  confidence: "high" | "medium" | "low";
  unreadable: UnreadableSource[];
}
