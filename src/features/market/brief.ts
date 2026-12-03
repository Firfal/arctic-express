import { createHash, randomUUID } from "node:crypto";
import type { CheckCompetitorClaimInput, CompetitorClaimResult } from "@/lib/contract";
import { cleanLines, extractEurPrice, textLabel } from "./extract";
import { createKeenable, fetchPages, sellerName, sourceUrl, urlKey } from "./keenable";
import demoPrices from "./demo-prices.json";
import type { BriefProduct, MarketBriefDetails, MarketListing, TrendProvider, UnreadableSource } from "./types";

export const demoProducts = demoPrices.map(({ id, title, description, department }) => ({
  id, title, description, category: department,
}));

const SEED_CAPTURED_AT = "2026-12-03T10:03:00.000Z";
const CACHE_MS = 10 * 60 * 1000;
const MAX_PAGES = 6;
const noHistory: TrendProvider = { async getTrend() { return null; } };

function productId(product: BriefProduct): string {
  return product.id ?? `market_${createHash("sha256").update(JSON.stringify([
    product.title, product.description, product.category, product.seededCompetitorUrls,
  ])).digest("hex").slice(0, 20)}`;
}

function productQuery(product: BriefProduct): string {
  return [product.title, product.description, product.category]
    .map((text) => textLabel(text ?? "")).filter(Boolean).join(" ");
}

function words(text: string): string[] {
  return text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "")
    .match(/[a-z0-9]{3,}/g)?.map((word) => word.replace(/s$/, "")) ?? [];
}

function related(product: BriefProduct, title: string, context: string): boolean {
  const productWords = [...new Set(words(product.title))];
  const titleWords = new Set(words(title));
  const evidence = new Set(words(title + " " + cleanLines(context).slice(0, 20).join(" ").slice(0, 1600)));
  const titleMatches = productWords.filter((word) => titleWords.has(word));
  return titleMatches.length > 0 &&
    productWords.filter((word) => evidence.has(word)).length >= Math.min(productWords.length, 2);
}

function distinctUrls(values: readonly string[]): string[] {
  const urls = new Map<string, string>();
  for (const value of values) {
    const url = sourceUrl(value);
    if (!url || sellerName(url) === "cards.keenable.ai") continue;
    const key = urlKey(url);
    if (!urls.has(key)) urls.set(key, url);
  }
  return [...urls.values()].slice(0, MAX_PAGES);
}

async function observe(
  product: BriefProduct, urls: string[], client = createKeenable(), forceLive = false, trend: TrendProvider = noHistory,
): Promise<{ live: MarketListing[]; unreadable: UnreadableSource[] }> {
  const pages = await fetchPages(client, urls, forceLive);
  const unreadable: UnreadableSource[] = [];
  const checkedAt = new Date().toISOString();
  const listings = await Promise.all(urls.map(async (url): Promise<MarketListing | null> => {
    const page = pages.get(urlKey(url));
    if (!page?.content) {
      unreadable.push({ sourceUrl: url, reason: "unreadable" });
      return null;
    }
    const title = textLabel(page.title ?? "");
    if (!title || !related(product, title, page.content)) {
      unreadable.push({ sourceUrl: url, reason: "unrelated_product" });
      return null;
    }
    const price = await extractEurPrice(page.content);
    if ("reason" in price) {
      unreadable.push({ sourceUrl: url, reason: price.reason });
      return null;
    }
    const offer = {
      id: randomUUID(),
      productId: productId(product),
      competitorName: sellerName(url),
      title,
      priceCents: price.priceCents,
      currency: "EUR" as const,
      fetchedAt: checkedAt,
      sourceUrl: url,
    };
    return { ...offer, provenance: "live", trend: await trend.getTrend(offer).catch(() => null) };
  }));
  return {
    live: listings.filter((listing) => listing !== null),
    unreadable: urls.flatMap((url) => unreadable.filter((source) => source.sourceUrl === url)),
  };
}

function summarize(live: MarketListing[], seeded: MarketListing[]): Pick<
  MarketBriefDetails, "stats" | "suggestedPriceRange" | "summary" | "confidence"
> {
  const listings = live.length ? live : seeded;
  const prices = listings.map(({ priceCents }) => priceCents).sort((a, b) => a - b);
  const min = prices[0];
  const max = prices.at(-1);
  if (min === undefined || max === undefined) {
    return { stats: null, suggestedPriceRange: null, summary: "No comparable EUR offers could be read.", confidence: "low" };
  }
  const middle = Math.floor(prices.length / 2);
  const upper = prices[middle] ?? max;
  const median = prices.length % 2 ? upper : Math.round((upper + (prices[middle - 1] ?? min)) / 2);
  const sellers = new Set(live.map((listing) => listing.competitorName)).size;
  const source = live.length ? "observed" : "seeded";
  const evidence = `${prices.length} ${source} EUR ${prices.length === 1 ? "offer" : "offers"}`;
  const rationale = prices.length === 1
    ? `There is only one ${source} offer. Use it as a starting reference and check more sellers before setting a price.`
    : `Start at the median of ${evidence}. The low and high prices bracket the available comparisons.`;
  return {
    summary: `${evidence} available. ${rationale}`,
    stats: { minCents: min, medianCents: median, maxCents: max, count: prices.length, currency: "EUR" },
    suggestedPriceRange: {
      lowCents: min, midCents: median, highCents: max, currency: "EUR", rationale,
      sourceUrls: listings.map((listing) => listing.sourceUrl),
    },
    confidence: sellers >= 3 ? "high" : sellers >= 2 ? "medium" : "low",
  };
}

async function buildBrief(product: BriefProduct, trendProvider: TrendProvider): Promise<MarketBriefDetails> {
  const client = createKeenable();
  const productKey = productId(product);
  const seed = demoPrices.find(({ id, title }) => id === product.id ||
    (!product.id && title.toLowerCase() === product.title.trim().toLowerCase()));
  const fallback: MarketListing[] = (seed?.offers ?? []).map((offer) => ({
    ...offer, id: randomUUID(), productId: productKey, currency: "EUR",
    fetchedAt: SEED_CAPTURED_AT, provenance: "seeded", trend: null,
  }));
  const unreadable: UnreadableSource[] = [];
  let found: string[] = [];
  try {
    const result = await client.search(`Comparable retail product pages for ${productQuery(product)} with prices in EUR in Finland.`, {
      maxResults: MAX_PAGES, snippetMaxLength: 300,
    });
    found = result.results.map(({ url }) => url);
    if (!found.length) unreadable.push({ sourceUrl: null, reason: "no_results" });
  } catch {
    unreadable.push({ sourceUrl: null, reason: "search_unavailable" });
  }

  const candidates = distinctUrls([
    ...(product.seededCompetitorUrls ?? []),
    ...fallback.map((offer) => offer.sourceUrl),
    ...found,
  ]);
  const observation = await observe(product, candidates, client, false, trendProvider);
  const liveKeys = new Set(observation.live.map((offer) => urlKey(offer.sourceUrl)));
  const seeded = fallback.filter((offer) => !liveKeys.has(urlKey(offer.sourceUrl)));
  return {
    id: randomUUID(), productId: productKey, fetchedAt: new Date().toISOString(),
    competitorPrices: [...observation.live, ...seeded],
    unreadable: [...unreadable, ...observation.unreadable],
    ...summarize(observation.live, seeded),
  };
}

export function createBriefLookup(trendProvider: TrendProvider = noHistory) {
  const cache = new Map<string, { startedAt: number; brief: Promise<MarketBriefDetails> }>();

  return {
    async read(id: string): Promise<MarketBriefDetails | null> {
      return (await cache.get(id)?.brief) ?? null;
    },
    get(product: BriefProduct, refresh = false): Promise<MarketBriefDetails> {
      const key = productId(product);
      const existing = cache.get(key);
      if (!refresh && existing && Date.now() - existing.startedAt < CACHE_MS) return existing.brief;
      const brief = buildBrief(product, trendProvider).catch((error: unknown) => {
        if (cache.get(key)?.brief === brief) cache.delete(key);
        throw error;
      });
      if (cache.size >= 100 && !cache.has(key)) {
        const first = cache.keys().next();
        if (!first.done) cache.delete(first.value);
      }
      cache.set(key, { startedAt: Date.now(), brief });
      return brief;
    },
  };
}

export async function verifyCompetitor(
  product: BriefProduct, input: CheckCompetitorClaimInput,
): Promise<CompetitorClaimResult> {
  const client = createKeenable();
  const label = textLabel(input.competitorName ?? "");
  const url = input.url ? sourceUrl(input.url) : null;
  let candidates: string[];
  if (input.url) {
    if (!url) return { found: false };
    candidates = distinctUrls([url]);
  } else {
    if (!label) return { found: false };
    try {
      const { results } = await client.search(`${productQuery(product)} at ${label}, EUR retail price.`, { maxResults: 4 });
      const claimedSeller = words(label.split(".")[0] ?? label).join("");
      if (!claimedSeller) return { found: false };
      candidates = distinctUrls(results.map((result) => result.url)).filter((candidate) =>
        words(sellerName(candidate).split(".")[0] ?? "").join("") === claimedSeller,
      );
    } catch {
      return { found: false };
    }
  }
  const { live } = await observe(product, candidates, client, true);
  const first = live[0];
  if (!first) return { found: false };
  const { competitorName, priceCents, currency, sourceUrl: citedUrl, fetchedAt } = first;
  return { found: true, competitorName, priceCents, currency, sourceUrl: citedUrl, fetchedAt };
}
