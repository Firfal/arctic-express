# Keenable market brief

From the repository root, use Node 22 and run:

```sh
npm ci
npm --prefix src/features/market run brief -- "Merino base layer"
```

You can also run `npm run brief -- "Merino base layer"` from this folder. The other demo titles are **Insulated winter boots** and **Arctic down parka**. Pass a description as the second argument for other products.

`getMarketBrief({ title, description, category?, seededCompetitorUrls? })` finds and reads comparable products through Keenable. The brief includes source URLs and retrieval times, EUR prices in integer cents, low/median/high statistics and a suggested range with its rationale and sources. Confidence reflects the number of distinct sellers with readable live data. The `unreadable` array explains which searches or pages yielded no usable evidence.

Every listing is `live`: it comes from a page Keenable returned for this run, potentially from its provider cache. `demo-prices.json` holds the demo products and the addresses of known competitor pages, which are read like any other page. It holds no prices. When the live search fails or nothing can be read, the brief has no competitor prices, no statistics and no range, and its summary and `unreadable` array say why. The negotiation claim check requires a fresh Keenable read and returns no claim when it cannot read the page.

The product ID overload reads the last cached brief in the current process. The product object overload caches up to 100 results and refreshes after ten minutes. `refreshMarketBrief(productId)` bypasses that cache. Caches reset on restart and are local to each server process.

## Configuration

- Keenable works without a key. The SDK uses `KEENABLE_API_KEY` when supplied and respects the repo's `KEENABLE_API_BASE`.
- Optional extraction model: set `MARKET_MODEL_API_KEY`, `MARKET_MODEL_BASE_URL` (defaults to `https://api.deepseek.com`) and `MARKET_MODEL_NAME` (defaults to `deepseek-chat`). For Verda, set its OpenAI-compatible base URL, key, and deployed model name. The model sees only numeric candidates and fixed labels when a page has conflicting prices. Without a configured model, an ambiguous live price is skipped and reported.
- Trend data defaults to `null`. To add Keenable Time Machine, implement `TrendProvider.getTrend(offer)` and pass it to `createBriefLookup` in the market folder. Return a sourced historical EUR price, direction, percent change, and window length, or `null` if no comparison is available.
- Onboarding reads a seeded store from the public catalog, or reads up to three public product pages linked by the supplied store URL. New catalog products still need their pricing rules set by the merchant before negotiation.
