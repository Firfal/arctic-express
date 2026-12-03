import "server-only";
import type { CheckCompetitorClaimInput, CompetitorClaimResult, MarketService, Product } from "@/lib/contract";
import { getProduct } from "@/lib/db/products";
import { competitorLookup, createBriefLookup, verifyCompetitor, type ClaimLookupFailure } from "./brief";
import { MarketInputError, readStoreCatalog } from "./catalog";
import type { BriefProduct, MarketBriefDetails } from "./types";

export { MarketInputError };
export type { ClaimLookupFailure };
export type { BriefProduct, MarketBriefDetails, PriceTrend, TrendProvider } from "./types";

const briefs = createBriefLookup();

function briefProduct(product: Product): BriefProduct {
  return { id: product.id, title: product.name, description: product.description };
}

export const onboardStore: MarketService["onboardStore"] = async ({ storeUrl }) => {
  const { store, products } = await readStoreCatalog(storeUrl);
  const catalogBriefs: MarketBriefDetails[] = [];
  for (const product of products) catalogBriefs.push(await briefs.get(briefProduct(product)));
  return { store, products, briefs: catalogBriefs };
};

export function getMarketBrief(product: BriefProduct): Promise<MarketBriefDetails>;
export function getMarketBrief(productId: string): Promise<MarketBriefDetails | null>;
export function getMarketBrief(product: BriefProduct | string): Promise<MarketBriefDetails | null> {
  return typeof product === "string" ? briefs.read(product) : briefs.get(product);
}

export const refreshMarketBrief = async (id: string): Promise<MarketBriefDetails> => {
  const product = getProduct(id);
  if (!product) throw new MarketInputError("Unknown product.");
  return briefs.get(briefProduct(product), true);
};

export const getCachedMarketBrief = (id: string) => briefs.readResolved(id);

export const describeCompetitorLookup = (product: Product, input: CheckCompetitorClaimInput) =>
  competitorLookup(briefProduct(product), input);

export async function checkCompetitorClaim(
  id: string, input: CheckCompetitorClaimInput, reportFailure?: (reason: ClaimLookupFailure) => void,
): Promise<CompetitorClaimResult> {
  const product = getProduct(id);
  if (!product) return { found: false };
  return verifyCompetitor(briefProduct(product), input, reportFailure);
}
