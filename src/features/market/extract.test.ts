import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractEurPrice } from "./extract";
import demoPrices from "./demo-prices.json";

const main = "# Merino base layer\nLong-sleeve merino wool base layer.\n";

beforeEach(() => {
  vi.stubEnv("MARKET_MODEL_API_KEY", "");
});

describe("price extraction on a product page", () => {
  it("keeps the product's own price and ignores a sale price under a later heading", async () => {
    const content = `${main}Price: 95,00 €\n## Similar items\nMerino beanie\nSale price: 25,00 €\n`;
    expect(await extractEurPrice(content)).toEqual({ priceCents: 9500 });
  });

  it.each(["## Customers also viewed", "### Reviews", "# Our picks"])("stops at any heading after the price (%s)", async (heading) => {
    const content = `${main}Sale price: 95,00 €\n${heading}\nPrice: 25,00 €\nSale price: 19,00 €\n`;
    expect(await extractEurPrice(content)).toEqual({ priceCents: 9500 });
  });

  it("stops at a heading after an unlabelled price too", async () => {
    const content = `${main}95,00 €\n## Similar items\nSale price: 25,00 €\n`;
    expect(await extractEurPrice(content)).toEqual({ priceCents: 9500 });
  });

  it("does not guess between two different labelled prices in the main section", async () => {
    for (const lines of ["Price: 95,00 €\nMerino beanie\nSale price: 25,00 €", "Sale price: 85,00 €\nPrice: 95,00 €"]) {
      expect(await extractEurPrice(`${main}${lines}\n`)).toEqual({ reason: "ambiguous_price" });
    }
  });

  it("still prefers a labelled price over an unlabelled amount, and the same price twice is one price", async () => {
    expect(await extractEurPrice(`${main}120,00 €\nSale price: 95,00 €\n`)).toEqual({ priceCents: 9500 });
    expect(await extractEurPrice(`${main}Price: 95,00 €\nNow: 95,00 €\n`)).toEqual({ priceCents: 9500 });
  });

  it("still refuses what it refused before", async () => {
    expect(await extractEurPrice(`${main}95,00 €\n120,00 €\n`)).toEqual({ reason: "ambiguous_price" });
    expect(await extractEurPrice(`${main}Price: 95,00 €\nPrice: 99,00 €\n`)).toEqual({ reason: "ambiguous_price" });
    expect(await extractEurPrice(`${main}## Similar items\nContact us for a quote.\n`)).toEqual({ reason: "no_eur_price" });
    expect(await extractEurPrice(`${main}Price: $95.00\n`)).toEqual({ reason: "no_eur_price" });
  });
});

describe("demo data", () => {
  it("holds page addresses only, never a price", () => {
    expect(JSON.stringify(demoPrices)).not.toMatch(/priceCents|fetchedAt|offers/);
    for (const product of demoPrices) {
      expect(Object.keys(product).sort()).toEqual(["competitorUrls", "department", "description", "id", "title"]);
      for (const url of product.competitorUrls) expect(url).toMatch(/^https:\/\//);
    }
  });
});
