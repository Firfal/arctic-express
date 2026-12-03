import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { GET as getMarketBriefRoute } from "@/app/api/market-briefs/[productId]/route";
import { POST as postOnboardingRoute } from "@/app/api/onboarding/route";
import { getReportView, runPricing } from "@/features/daily-pricing";
import { getDb } from "@/lib/db";
import { getProduct } from "@/lib/db/products";
import { seedDemoStore } from "@/lib/db/seed";
import { checkCompetitorClaim, getMarketBrief, refreshMarketBrief } from "./index";

const demoMerinoId = "prod_demo_base_layer";
const alpinstoreUrl = "https://alpinstore.com/en/176923-mens-200-oasis-ls-crewe-icebreaker-black.html";
const storeUrl = "https://merchant.example.com/";
const storeProductUrl = "https://merchant.example.com/products/cycling-jacket";
const competitorUrl = "https://outfitter.example.com/products/cycling-jacket";
const fetchPayload = z.object({
  urls: z.array(z.string()),
  retrieval: z.object({ max_age_hours: z.number().optional() }).optional(),
});

let directory: string;

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), "arctic-market-tests-"));
});

beforeEach(() => {
  vi.stubEnv("DATABASE_PATH", join(directory, "market.db"));
  vi.stubEnv("KEENABLE_API_BASE", "https://api.keenable.ai/v1");
  vi.stubEnv("KEENABLE_API_KEY", "");
  vi.stubEnv("MARKET_MODEL_API_KEY", "");
  seedDemoStore(getDb());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

afterAll(() => {
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

interface ProviderPage {
  title: string;
  content: string;
}

function provider({
  results = [],
  page,
}: {
  results?: { title: string; url: string }[];
  page: (url: string) => ProviderPage | undefined;
}) {
  const pageReads: { url: string; maxAgeHours?: number }[] = [];
  vi.stubGlobal("fetch", async (input: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
    const endpoint = new URL(String(input));
    if (endpoint.hostname !== "api.keenable.ai") throw new Error("Unexpected request host");
    if (endpoint.pathname === "/v1/search/public") {
      return Response.json({ query: "fixture", mode: "pro", results });
    }
    if (endpoint.pathname !== "/v1/fetch/public" || typeof init?.body !== "string") {
      throw new Error("Unexpected request to Keenable");
    }
    const { urls, retrieval } = fetchPayload.parse(JSON.parse(init.body));
    return Response.json({
      results: urls.map((url) => {
        pageReads.push({ url, maxAgeHours: retrieval?.max_age_hours });
        const content = page(url);
        return content ? { url, ...content, truncated: false, total_chars: content.content.length }
          : { url, error: { status: 403, code: "target_blocked", message: "Page unavailable" } };
      }),
    });
  });
  return pageReads;
}

describe("market service acceptance", () => {
  it("onboards a merchant catalog once and exposes the sourced brief from the GET route", async () => {
    const pageReads = provider({
      results: [{ url: competitorUrl, title: "Windproof cycling jacket" }],
      page(url) {
        if (url === storeUrl) return {
          title: "Merchant store",
          content: "[Windproof cycling jacket](/products/cycling-jacket)",
        };
        if (url === storeProductUrl) return { title: "Windproof cycling jacket", content: "Price: €89.00" };
        if (url === competitorUrl) return { title: "Windproof cycling jacket", content: "Price: €74.50" };
      },
    });
    const post = () => postOnboardingRoute(new Request("http://localhost/api/onboarding", {
      method: "POST",
      body: JSON.stringify({ storeUrl }),
    }));
    const response = await post();
    expect(response.status).toBe(200);
    const body = await response.json();
    const publicProduct = z.object({ id: z.string() }).parse(body.products[0]);
    expect(body.products).toEqual([expect.objectContaining({
      name: "Windproof cycling jacket", listPriceCents: 8900, currency: "EUR",
    })]);
    expect(getProduct(publicProduct.id)).toMatchObject({ name: "Windproof cycling jacket", listPriceCents: 8900 });

    const getResponse = await getMarketBriefRoute(new Request("http://localhost/api/market-briefs"), {
      params: Promise.resolve({ productId: publicProduct.id }),
    });
    expect(getResponse.status).toBe(200);
    expect(await getResponse.json()).toMatchObject({ brief: {
      productId: publicProduct.id,
      competitorPrices: [expect.objectContaining({
        sourceUrl: competitorUrl, priceCents: 7450, provenance: "live",
      })],
    } });

    const second = await post();
    expect(await second.json()).toEqual(body);
    expect(pageReads.filter(({ url }) => url === storeProductUrl)).toHaveLength(1);
  });

  it("refreshes the saved product brief with changed evidence for the daily pricing service", async () => {
    let cents = 9200;
    provider({
      page(url) {
        if (url === alpinstoreUrl) return {
          title: "Merino base layer",
          content: `Price: €${(cents / 100).toFixed(2)}`,
        };
      },
    });

    const first = await refreshMarketBrief(demoMerinoId);
    expect(first.competitorPrices).toContainEqual(expect.objectContaining({
      sourceUrl: alpinstoreUrl, priceCents: 9200, provenance: "live",
    }));
    expect(await getMarketBrief(demoMerinoId)).toEqual(first);

    cents = 8100;
    const second = await refreshMarketBrief(demoMerinoId);
    expect(second.competitorPrices).toContainEqual(expect.objectContaining({
      sourceUrl: alpinstoreUrl, priceCents: 8100, provenance: "live",
    }));
    expect(await getMarketBrief(demoMerinoId)).toEqual(second);
  });

  it("does not attribute a similarly named domain's listing to the named competitor", async () => {
    const similarUrl = "https://not-alpinstore.example.com/products/merino-base-layer";
    provider({
      results: [{ url: similarUrl, title: "Merino base layer" }],
      page(url) {
        if (url === similarUrl) return { title: "Merino base layer", content: "Price: €84.11" };
      },
    });

    expect(await checkCompetitorClaim(demoMerinoId, { competitorName: "Alpinstore" }))
      .toEqual({ found: false });
  });

  it("checks a claim with a fresh fetch and has no price at all for a known page it cannot read", async () => {
    let livePriceAvailable = false;
    const pageReads = provider({
      page(url) {
        if (url === alpinstoreUrl && livePriceAvailable) return {
          title: "Merino base layer", content: "Price: €84.11",
        };
      },
    });
    const emptyBrief = await refreshMarketBrief(demoMerinoId);
    expect(emptyBrief.competitorPrices).toEqual([]);
    expect(emptyBrief.unreadable).toContainEqual({ sourceUrl: alpinstoreUrl, reason: "unreadable" });
    expect(await getMarketBrief(demoMerinoId)).toEqual(emptyBrief);

    const claim = { url: alpinstoreUrl, claimedPriceCents: 1099 };
    expect(await checkCompetitorClaim(demoMerinoId, claim)).toEqual({ found: false });

    livePriceAvailable = true;
    expect(await checkCompetitorClaim(demoMerinoId, claim)).toEqual({
      found: true, competitorName: "alpinstore.com", currency: "EUR", priceCents: 8411,
      sourceUrl: alpinstoreUrl, fetchedAt: expect.any(String),
    });
    expect(pageReads.slice(-2)).toEqual([
      { url: alpinstoreUrl, maxAgeHours: 0 },
      { url: alpinstoreUrl, maxAgeHours: 0 },
    ]);
  });

  it("leaves every price alone and records no market data when the network is cut during a pricing run", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    const priceOf = () => getProduct(demoMerinoId)?.listPriceCents;
    const before = priceOf();
    const report = await runPricing({ db: getDb() });
    expect(report.status).toBe("completed");
    expect(report.changes).toEqual([]);
    expect(report.competitorPrices).toEqual([]);
    expect(priceOf()).toBe(before);
    const decisions = getReportView(getDb()).latest?.decisions ?? [];
    expect(decisions.length).toBeGreaterThan(0);
    for (const decision of decisions) {
      expect(decision.reason).toMatch(/^No market data/);
      expect(decision.sources).toEqual([]);
      expect(decision.newPriceCents).toBe(decision.oldPriceCents);
    }
  });

  it("keeps known competitor pages out of the prices unless this run read them, even when the search answers", async () => {
    const liveUrl = "https://shop-a.example.com/products/merino-base-layer";
    provider({
      results: [{ url: liveUrl, title: "Merino base layer" }],
      page(url) {
        if (url === liveUrl) return { title: "Merino base layer", content: "Price: €95.00" };
      },
    });
    const brief = await refreshMarketBrief(demoMerinoId);
    expect(brief.competitorPrices.map(({ sourceUrl, priceCents }) => [sourceUrl, priceCents])).toEqual([[liveUrl, 9500]]);
    expect(brief.stats).toMatchObject({ count: 1, medianCents: 9500 });
    expect(brief.suggestedPriceRange?.sourceUrls).toEqual([liveUrl]);
  });
});
