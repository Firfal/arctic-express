import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CompetitorPrice, MarketBrief } from "@/lib/contract";
import { openDb, type Db } from "@/lib/db";
import { getProduct } from "@/lib/db/products";
import { DEMO_PRODUCTS, seedDemoStore } from "@/lib/db/seed";
import { NotImplementedError } from "@/lib/http";
import { formatEuro } from "./format";
import { getReportView, MARKET_TIMEOUT_MS, readLatestReport, runPricing, type PricingMarket } from "./index";
import { decidePrice, FLOOR_HELD_PHRASE, medianCents, NO_MARKET_DATA_PHRASE } from "./rule";

const BASE_LAYER = "prod_demo_base_layer"; // list 8900, floor 5300
const BOOTS = "prod_demo_winter_boots"; // list 15900, floor 10500
const PARKA = "prod_demo_down_parka"; // list 34900, floor 22000

const DAY_1 = "2026-12-03T08:00:00.000Z";
const DAY_2 = "2026-12-04T08:00:00.000Z";

let db: Db;

beforeEach(() => {
  db = openDb(":memory:");
  seedDemoStore(db);
});

/** A market service that only knows the prices the test gives it. */
function fakeMarket(pricesByProduct: Record<string, number[]>, fetchedAt = DAY_1): PricingMarket & { calls: string[] } {
  const calls: string[] = [];
  const brief = (productId: string): MarketBrief => ({
    id: `brief_${productId}`,
    productId,
    summary: "Test market",
    fetchedAt,
    competitorPrices: (pricesByProduct[productId] ?? []).map(
      (priceCents, index): CompetitorPrice => ({
        id: `cp_${productId}_${index}`,
        productId,
        competitorName: `Shop ${index + 1}`,
        title: `Offer ${index + 1}`,
        priceCents,
        currency: "EUR",
        sourceUrl: `https://shop${index + 1}.example/${productId}`,
        fetchedAt,
      }),
    ),
  });
  return {
    calls,
    refreshMarketBrief: async (productId) => {
      calls.push(productId);
      return brief(productId);
    },
    getMarketBrief: async (productId) => brief(productId),
  };
}

const notBuiltYet: PricingMarket = {
  refreshMarketBrief: async () => {
    throw new NotImplementedError(2, "Market brief refresh");
  },
  getMarketBrief: async () => {
    throw new NotImplementedError(2, "Market brief lookup");
  },
};

function price(productId: string): number {
  return getProduct(productId, db)!.listPriceCents;
}

function rowsOf(runId: string) {
  return db
    .prepare("SELECT product_id, old_price_cents, new_price_cents, reason, sources FROM price_changes WHERE run_id = ?")
    .all(runId) as { product_id: string; old_price_cents: number; new_price_cents: number; reason: string; sources: string }[];
}

describe("the rule (pure)", () => {
  it("takes the median, in whole cents", () => {
    expect(medianCents([])).toBeNull();
    expect(medianCents([9000, 8000, 8500])).toBe(8500);
    expect(medianCents([8000, 8501])).toBe(8250);
  });

  it("moves down to the market median, rounded to a whole euro toward the current price", () => {
    const decision = decidePrice({ currentCents: 8900, anchorCents: 8900, floorCents: 5300, competitorPricesCents: [8450, 8390, 8620] });
    expect(decision.newPriceCents).toBe(8500); // median 8450 -> €85, not past the market
    expect(decision.floorHeld).toBe(false);
    expect(decision.reason).toContain("Lowered from €89 to €85");
  });

  it("moves up to the market median, rounded down to a whole euro", () => {
    const decision = decidePrice({ currentCents: 8900, anchorCents: 8900, floorCents: 5300, competitorPricesCents: [9450, 9390, 9620] });
    expect(decision.newPriceCents).toBe(9400);
    expect(decision.reason).toContain("Raised from €89 to €94");
  });

  it("never moves more than 10% of the day's opening price", () => {
    const down = decidePrice({ currentCents: 8900, anchorCents: 8900, floorCents: 5300, competitorPricesCents: [6000] });
    expect(down.newPriceCents).toBe(8100); // 8900 - 890 = 8010 -> €81
    expect(down.capped).toBe(true);
    const up = decidePrice({ currentCents: 8900, anchorCents: 8900, floorCents: 5300, competitorPricesCents: [20000] });
    expect(up.newPriceCents).toBe(9700); // 8900 + 890 = 9790 -> €97
    expect(up.capped).toBe(true);
  });

  it("stops at the lowest clean price at or above the floor when the market is cheaper", () => {
    const decision = decidePrice({ currentCents: 5600, anchorCents: 5600, floorCents: 5350, competitorPricesCents: [4000, 4200] });
    expect(decision.newPriceCents).toBe(5400);
    expect(decision.newPriceCents).toBeGreaterThanOrEqual(5350);
    expect(decision.floorHeld).toBe(true);
    expect(decision.reason).toContain(FLOOR_HELD_PHRASE);
  });

  it("never returns a price under the floor, whatever the market says", () => {
    for (const current of [5300, 5301, 5350, 5399, 5400, 5900, 8900, 20000]) {
      for (const market of [100, 1, 5299, 5300, 5301, 5350, 8899, 30000]) {
        for (const floor of [5300, 5250, 5299]) {
          if (current < floor) continue;
          const decision = decidePrice({ currentCents: current, anchorCents: current, floorCents: floor, competitorPricesCents: [market] });
          expect(decision.newPriceCents).toBeGreaterThanOrEqual(floor);
          expect(Number.isInteger(decision.newPriceCents)).toBe(true);
          if (market < current) expect(decision.newPriceCents).toBeLessThanOrEqual(current);
        }
      }
    }
  });

  it("changes nothing without market data or without a floor", () => {
    const noData = decidePrice({ currentCents: 8900, anchorCents: 8900, floorCents: 5300, competitorPricesCents: [] });
    expect(noData.newPriceCents).toBe(8900);
    expect(noData.reason).toContain(NO_MARKET_DATA_PHRASE);
    const noFloor = decidePrice({ currentCents: 8900, anchorCents: 8900, floorCents: null, competitorPricesCents: [7000] });
    expect(noFloor.newPriceCents).toBe(8900);
  });

  it("formats money without floating point", () => {
    expect(formatEuro(8900)).toBe("€89");
    expect(formatEuro(8950)).toBe("€89.50");
    expect(formatEuro(1234505)).toBe("€12,345.05");
  });
});

describe("runPricing", () => {
  it("moves prices toward the market and records old price, new price, reason and sources", async () => {
    const market = fakeMarket({ [BASE_LAYER]: [8450, 8390, 8620], [BOOTS]: [16500, 16900, 16200], [PARKA]: [34900] });
    const report = await runPricing({ db, market, now: () => DAY_1 });

    expect(market.calls.sort()).toEqual(DEMO_PRODUCTS.map((p) => p.id).sort());
    expect(price(BASE_LAYER)).toBe(8500);
    expect(price(BOOTS)).toBe(16500);
    expect(price(PARKA)).toBe(34900);

    expect(report.status).toBe("completed");
    expect(report.changes.map((c) => c.productId).sort()).toEqual([BASE_LAYER, BOOTS].sort());
    const change = report.changes.find((c) => c.productId === BASE_LAYER)!;
    expect(change.oldPriceCents).toBe(8900);
    expect(change.newPriceCents).toBe(8500);
    expect(change.reason).toContain("market median is €84.50 across 3 competitors");
    expect(change.sources).toHaveLength(3);
    expect(change.sources[0]).toEqual({
      competitorName: "Shop 1",
      priceCents: 8450,
      sourceUrl: `https://shop1.example/${BASE_LAYER}`,
      fetchedAt: DAY_1,
    });
    expect(report.competitorPrices).toHaveLength(7);

    // Stored: one row per product checked, each with its sources.
    const rows = rowsOf(report.runId);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      const sources = JSON.parse(row.sources) as { sourceUrl: string }[];
      expect(sources.length).toBeGreaterThan(0);
      for (const source of sources) expect(source.sourceUrl).toMatch(/^https:\/\//);
    }
  });

  it("never takes a price below the floor when every competitor is cheaper, and says the floor held", async () => {
    // Bring the base layer close to its floor (5300) so that the 10% cap is not what stops it.
    db.prepare("UPDATE products SET list_price_cents = 5600 WHERE id = ?").run(BASE_LAYER);
    const market = fakeMarket({ [BASE_LAYER]: [3900, 4100, 4500] });
    const report = await runPricing({ db, market, now: () => DAY_1 });

    expect(price(BASE_LAYER)).toBe(5300);
    const change = report.changes.find((c) => c.productId === BASE_LAYER)!;
    expect(change.newPriceCents).toBe(5300);
    expect(change.reason).toContain(FLOOR_HELD_PHRASE);
    expect(change.reason).not.toMatch(/53\.00|5300/); // the reason does not need to print the floor's digits

    // Day after day the market stays cheaper: the price stays on the floor.
    await runPricing({ db, market, now: () => DAY_2 });
    expect(price(BASE_LAYER)).toBe(5300);
    const view = getReportView(db);
    expect(view.latest!.floorHeld).toBe(1);
    expect(view.latest!.decisions.find((d) => d.productId === BASE_LAYER)!.floorHeld).toBe(true);
  });

  it("walks down 10% a day and still stops at the floor", async () => {
    const market = fakeMarket({ [BASE_LAYER]: [2000] });
    const days = ["03", "04", "05", "06", "07", "08", "09", "10"].map((d) => `2026-12-${d}T08:00:00.000Z`);
    const seen: number[] = [];
    for (const day of days) {
      await runPricing({ db, market, now: () => day });
      seen.push(price(BASE_LAYER));
    }
    expect(seen[0]).toBe(8100);
    expect(seen[1]).toBe(7300);
    expect(Math.min(...seen)).toBe(5300);
    expect(seen.at(-1)).toBe(5300);
  });

  it("records 'no market data' and changes nothing when the market service is not built", async () => {
    const report = await runPricing({ db, market: notBuiltYet, now: () => DAY_1 });
    expect(report.status).toBe("completed");
    expect(report.changes).toEqual([]);
    expect(report.competitorPrices).toEqual([]);
    for (const product of DEMO_PRODUCTS) expect(price(product.id)).toBe(product.listPriceCents);
    const rows = rowsOf(report.runId);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.new_price_cents).toBe(row.old_price_cents);
      expect(row.reason).toContain(NO_MARKET_DATA_PHRASE);
      expect(row.sources).toBe("[]");
    }
    expect(getReportView(db).latest).toMatchObject({ productsChecked: 3, pricesChanged: 0, withoutMarketData: 3 });
  });

  it("records 'no market data' for a product the market returns nothing for, and still prices the others", async () => {
    const report = await runPricing({ db, market: fakeMarket({ [BOOTS]: [15000] }), now: () => DAY_1 });
    expect(price(BASE_LAYER)).toBe(8900);
    expect(price(BOOTS)).toBe(15000);
    const row = rowsOf(report.runId).find((r) => r.product_id === BASE_LAYER)!;
    expect(row.reason).toContain(NO_MARKET_DATA_PHRASE);
  });

  it("ignores competitor prices without a usable source or amount", async () => {
    const market = fakeMarket({ [BASE_LAYER]: [7000] });
    const refresh = market.refreshMarketBrief;
    market.refreshMarketBrief = async (productId) => {
      const brief = await refresh(productId);
      brief.competitorPrices = brief.competitorPrices.map((p) => ({ ...p, sourceUrl: "not a link" }));
      return brief;
    };
    await runPricing({ db, market, now: () => DAY_1 });
    expect(price(BASE_LAYER)).toBe(8900);
  });

  it("caps the movement of one day", async () => {
    await runPricing({ db, market: fakeMarket({ [BASE_LAYER]: [6000], [PARKA]: [60000] }), now: () => DAY_1 });
    expect(price(BASE_LAYER)).toBe(8100);
    expect(price(PARKA)).toBe(38300); // 34900 + 3490 = 38390 -> €383
  });

  it("changes nothing the second time when run twice in a row", async () => {
    const market = fakeMarket({ [BASE_LAYER]: [6000], [BOOTS]: [16500, 16900, 16200], [PARKA]: [20000] });
    await runPricing({ db, market, now: () => DAY_1 });
    const after = DEMO_PRODUCTS.map((p) => price(p.id));
    const second = await runPricing({ db, market, now: () => "2026-12-03T08:00:05.000Z" });
    expect(DEMO_PRODUCTS.map((p) => price(p.id))).toEqual(after);
    expect(second.changes).toEqual([]);
    expect(rowsOf(second.runId)).toHaveLength(3);
  });

  it("counts the same source page once, keeping its most recent price", async () => {
    const market = fakeMarket({ [BASE_LAYER]: [8100, 8800, 8900] });
    const refresh = market.refreshMarketBrief;
    market.refreshMarketBrief = async (productId) => {
      const brief = await refresh(productId);
      const first = brief.competitorPrices[0];
      if (first) {
        brief.competitorPrices.push(
          { ...first, id: "dup_old", sourceUrl: first.sourceUrl.replace("https://", "https://www.") + "/#top" },
          { ...first, id: "dup_new", priceCents: 8200, fetchedAt: "2026-12-03T09:00:00.000Z" },
        );
      }
      return brief;
    };
    const report = await runPricing({ db, market, now: () => DAY_1 });
    expect(price(BASE_LAYER)).toBe(8800); // 8200, 8800, 8900 -> median 8800
    expect(report.competitorPrices.filter((p) => p.productId === BASE_LAYER).map((p) => p.priceCents).sort()).toEqual([
      8200, 8800, 8900,
    ]);
  });

  it("records a timeout as no market data and still completes", async () => {
    vi.useFakeTimers();
    try {
      const market = fakeMarket({ [BOOTS]: [15000] });
      const refresh = market.refreshMarketBrief;
      market.refreshMarketBrief = (productId) =>
        productId === BASE_LAYER ? new Promise<MarketBrief>(() => {}) : refresh(productId);
      market.getMarketBrief = () => new Promise<MarketBrief | null>(() => {});
      const pending = runPricing({ db, market, now: () => DAY_1 });
      await vi.advanceTimersByTimeAsync(MARKET_TIMEOUT_MS + 6_000);
      const report = await pending;
      expect(report.status).toBe("completed");
      expect(price(BASE_LAYER)).toBe(8900);
      expect(price(BOOTS)).toBe(15000);
      expect(rowsOf(report.runId).find((r) => r.product_id === BASE_LAYER)!.reason).toContain(
        `${NO_MARKET_DATA_PHRASE}: the market search timed out`,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes a run left 'running' by a crash, and the next run goes through", async () => {
    db.prepare("INSERT INTO pricing_runs (id, status, started_at) VALUES ('run_crashed', 'running', ?)").run(
      "2026-12-03T07:00:00.000Z",
    );
    const report = await runPricing({ db, market: fakeMarket({ [BASE_LAYER]: [8500] }), now: () => DAY_1 });
    expect(report.status).toBe("completed");
    expect(price(BASE_LAYER)).toBe(8500);
    const statuses = db.prepare("SELECT id, status FROM pricing_runs ORDER BY started_at").all();
    expect(statuses).toEqual([
      { id: "run_crashed", status: "failed" },
      { id: report.runId, status: "completed" },
    ]);
  });

  it("counts the day's 10% from a price the merchant set by hand after a run", async () => {
    const market = fakeMarket({ [BASE_LAYER]: [6000] });
    await runPricing({ db, market, now: () => DAY_1 });
    expect(price(BASE_LAYER)).toBe(8100);
    db.prepare("UPDATE products SET list_price_cents = 10000 WHERE id = ?").run(BASE_LAYER); // by hand
    await runPricing({ db, market, now: () => "2026-12-03T10:00:00.000Z" });
    expect(price(BASE_LAYER)).toBe(9000); // 10% under 10000, not held to the 8900 band
    await runPricing({ db, market, now: () => "2026-12-03T11:00:00.000Z" });
    expect(price(BASE_LAYER)).toBe(9000); // still once a day
  });

  it("leaves the price alone and says so if the database refuses the change", async () => {
    db.exec(
      "CREATE TRIGGER test_refuse BEFORE UPDATE OF list_price_cents ON products BEGIN SELECT RAISE(ABORT, 'price refused'); END",
    );
    const report = await runPricing({ db, market: fakeMarket({ [BASE_LAYER]: [8000] }), now: () => DAY_1 });
    expect(report.status).toBe("completed");
    expect(report.changes).toEqual([]);
    expect(rowsOf(report.runId).find((r) => r.product_id === BASE_LAYER)!.reason).toContain("refused");
  });
});

describe("the report read model", () => {
  function addDeal(productId: string, agreedPriceCents: number, createdAt: string) {
    const negotiationId = `neg_${Math.random().toString(36).slice(2)}`;
    db.prepare(
      "INSERT INTO negotiations (id, product_id, buyer_kind, channel, status, created_at, updated_at) VALUES (?, ?, 'agent', 'mcp', 'agreed', ?, ?)",
    ).run(negotiationId, productId, createdAt, createdAt);
    db.prepare(
      "INSERT INTO deals (id, negotiation_id, quantity, agreed_price_cents, concessions, created_at) VALUES (?, ?, 1, ?, '[]', ?)",
    ).run(`deal_${negotiationId}`, negotiationId, agreedPriceCents, createdAt);
  }

  it("is empty and honest before the first run", () => {
    expect(readLatestReport(db)).toBeNull();
    const view = getReportView(db);
    expect(view.latest).toBeNull();
    expect(view.history).toEqual([]);
    expect(view.deals).toEqual([]);
    expect(view.rule).toMatch(/median competitor price/);
  });

  it("shows the latest run first, with every product's decision, and keeps the history", async () => {
    await runPricing({ db, market: fakeMarket({ [BASE_LAYER]: [8450, 8390, 8620] }), now: () => DAY_1 });
    const latest = await runPricing({ db, market: fakeMarket({ [BASE_LAYER]: [8000] }, DAY_2), now: () => DAY_2 });

    const view = getReportView(db);
    expect(view.history).toHaveLength(2);
    expect(view.history[0]?.runId).toBe(latest.runId);
    expect(view.latest).toMatchObject({ runId: latest.runId, productsChecked: 3, pricesChanged: 1, withoutMarketData: 2 });

    const decision = view.latest!.decisions.find((d) => d.productId === BASE_LAYER)!;
    expect(decision).toMatchObject({ oldPriceCents: 8500, newPriceCents: 8000, marketMedianCents: 8000, floorCents: 5300 });
    expect(decision.sources[0]).toMatchObject({ competitorName: "Shop 1", title: "Offer 1", priceCents: 8000 });
    expect(readLatestReport(db)!.runId).toBe(latest.runId);
  });

  it("lists agreed deal prices per product and recommends a price only with enough deals", () => {
    addDeal(BASE_LAYER, 7900, "2026-12-03T09:00:00.000Z");
    addDeal(BASE_LAYER, 8200, "2026-12-03T09:10:00.000Z");
    addDeal(BOOTS, 14000, "2026-12-03T09:20:00.000Z");

    let view = getReportView(db);
    const few = view.deals.find((d) => d.productId === BASE_LAYER)!;
    expect(few.deals).toHaveLength(2);
    expect(few.recommendation).toBeNull();

    addDeal(BASE_LAYER, 8050, "2026-12-03T09:30:00.000Z");
    view = getReportView(db);
    const enough = view.deals.find((d) => d.productId === BASE_LAYER)!;
    expect(enough.medianAgreedCents).toBe(8050);
    expect(enough.listPriceCents).toBe(8900);
    expect(enough.recommendation).toContain("€80");
    expect(view.deals.find((d) => d.productId === BOOTS)!.recommendation).toBeNull();
    expect(view.deals.find((d) => d.productId === PARKA)).toBeUndefined();
  });

  it("puts the deals accepted since the previous run in the contract report", async () => {
    await runPricing({ db, market: notBuiltYet, now: () => DAY_1 });
    addDeal(BASE_LAYER, 8000, "2026-12-03T12:00:00.000Z");
    const report = await runPricing({ db, market: notBuiltYet, now: () => DAY_2 });
    expect(report.acceptedDeals).toHaveLength(1);
    expect(report.acceptedDeals[0]).toMatchObject({ productId: BASE_LAYER, agreedPriceCents: 8000, quantity: 1 });
  });
});
