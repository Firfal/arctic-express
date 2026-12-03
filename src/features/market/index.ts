/**
 * OWNER: issue #2, store onboarding and market brief (Keenable).
 *
 * Belongs here: reading a store's products and prices, the Keenable client
 * (search and fetch), finding competitors and their prices with sources, the
 * per-product brief cache (tables `market_briefs`, `competitor_prices`), and
 * the live check of a buyer's "the competitor is cheaper" claim.
 *
 * Other issues call the functions below and nothing else from this folder:
 * #3 calls refreshMarketBrief, #5 calls checkCompetitorClaim.
 * The exported shape is `MarketService` in src/lib/contract.ts.
 */
import "server-only";
import type { MarketService } from "@/lib/contract";
import { NotImplementedError } from "@/lib/http";

const ISSUE = 2;

export const onboardStore: MarketService["onboardStore"] = async () => {
  throw new NotImplementedError(ISSUE, "Store onboarding");
};

export const getMarketBrief: MarketService["getMarketBrief"] = async () => {
  throw new NotImplementedError(ISSUE, "Market brief lookup");
};

export const refreshMarketBrief: MarketService["refreshMarketBrief"] = async () => {
  throw new NotImplementedError(ISSUE, "Market brief refresh");
};

export const checkCompetitorClaim: MarketService["checkCompetitorClaim"] = async () => {
  throw new NotImplementedError(ISSUE, "Competitor claim check");
};
