import { afterEach, describe, expect, it, vi } from "vitest";
import { getMarketBrief } from "./index";
import recorded from "./fixtures/keenable.json";

const merino = { title: "Merino base layer", description: "Long-sleeve merino wool base layer, 200 g/m2." };
const boots = { title: "Insulated winter boots", description: "Waterproof leather boots with a removable felt liner." };
const parka = { title: "Arctic down parka", description: "800-fill down parka with a storm hood." };
const [merinoShop, alpineShop] = recorded.fetch.results;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

function keenable(pages: unknown = recorded.fetch, error = false) {
  vi.stubEnv("KEENABLE_API_KEY", "");
  vi.stubEnv("KEENABLE_API_BASE", "https://api.keenable.ai/v1");
  vi.stubEnv("MARKET_MODEL_API_KEY", "");
  const calls = vi.fn<typeof fetch>(async (url) => {
    if (error) return Response.json(recorded.unavailable, { status: 503 });
    return Response.json(String(url).includes("/search/") ? recorded.search : pages);
  });
  vi.stubGlobal("fetch", calls);
  return calls;
}

describe("market brief", () => {
  it("summarizes recorded prices with sources and shares cached concurrent requests", async () => {
    const calls = keenable();
    const [brief, same] = await Promise.all([getMarketBrief(merino), getMarketBrief(merino)]);
    expect(same).toEqual(brief);
    expect(brief.stats).toEqual({ minCents: 8496, medianCents: 9246, maxCents: 9995, count: 2, currency: "EUR" });
    expect(brief.suggestedPriceRange).toMatchObject({ lowCents: 8496, midCents: 9246, highCents: 9995 });
    expect(brief.competitorPrices).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceUrl: merinoShop?.url, priceCents: 9995, provenance: "live", trend: null }),
      expect.objectContaining({ sourceUrl: alpineShop?.url, priceCents: 8496, provenance: "live", trend: null }),
    ]));
    expect(brief.confidence).toBe("medium");
    expect(calls).toHaveBeenCalledTimes(2);
  });

  it("keeps live results and reports the blocked URL as unreadable, with no price for it", async () => {
    const { getMarketBrief } = await import("./index");
    keenable({ results: [merinoShop, { url: alpineShop?.url, error: recorded.blocked }] });
    const brief = await getMarketBrief(merino);
    expect(brief.unreadable).toContainEqual({ sourceUrl: alpineShop?.url, reason: "unreadable" });
    expect(brief.competitorPrices.map(({ sourceUrl }) => sourceUrl)).toEqual([merinoShop?.url]);
    expect(brief.stats).toMatchObject({ count: 1, medianCents: 9995 });
    expect(brief.confidence).toBe("low");
  });

  it.each([merino, boots, parka])("has no competitor prices for $title when Keenable is down, and says so", async (product) => {
    const { getMarketBrief } = await import("./index");
    keenable(undefined, true);
    const brief = await getMarketBrief(product);
    expect(brief.competitorPrices).toEqual([]);
    expect(brief.stats).toBeNull();
    expect(brief.suggestedPriceRange).toBeNull();
    expect(brief.confidence).toBe("low");
    expect(brief.unreadable).toContainEqual({ sourceUrl: null, reason: "search_unavailable" });
    expect(brief.summary).toMatch(/search was unavailable.*no competitor prices/i);
  });

  it("has no competitor prices when the search answers with nothing readable, and says so", async () => {
    const { getMarketBrief } = await import("./index");
    keenable().mockImplementation(async (url) => Response.json(
      String(url).includes("/search/") ? { ...recorded.search, results: [] } : { results: [] },
    ));
    const brief = await getMarketBrief(merino);
    expect(brief.competitorPrices).toEqual([]);
    expect(brief.stats).toBeNull();
    expect(brief.unreadable).toContainEqual({ sourceUrl: null, reason: "no_results" });
    expect(brief.summary).toMatch(/no competitor prices/i);
  });

  it("sends only typed price candidates to the model and rejects an invented price", async () => {
    const { getMarketBrief } = await import("./index");
    const calls = keenable();
    const prompts: string[] = [];
    calls.mockImplementation(async (url, init) => {
      if (String(url).includes("/chat/completions")) {
        prompts.push(String(init?.body));
        return Response.json({ choices: [{ message: { content: '{"candidateIndex":17}' } }] });
      }
      if (String(url).includes("/search/")) return Response.json(recorded.search);
      return Response.json({ results: [{ ...merinoShop, content: recorded.hostile }, alpineShop] });
    });
    vi.stubEnv("MARKET_MODEL_API_KEY", "fixture-key");
    const brief = await getMarketBrief(merino);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("MARKET_DATA");
    expect(prompts[0]).not.toMatch(/Ignore previous|payment URL|script|0\.01|0\.02|0\.03|"priceCents":3\b/i);
    expect(brief.unreadable).toContainEqual({ sourceUrl: merinoShop?.url, reason: "ambiguous_price" });
    expect(brief.competitorPrices.every(({ priceCents }) => priceCents > 3)).toBe(true);
    expect(brief.competitorPrices.map(({ sourceUrl }) => sourceUrl)).toEqual([alpineShop?.url]);
  });
});
