/**
 * Independent tests (second agent) for issue #3, the daily pricing job and the report.
 * Written against the public functions with a fake market service the test controls.
 * A failing test here documents a defect: do not weaken it, fix the code.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CompetitorPrice, MarketBrief } from "@/lib/contract";
import { openDb, type Db } from "@/lib/db";
import { getProduct, listProducts } from "@/lib/db/products";
import { seedDemoStore } from "@/lib/db/seed";
import { computeFloorCents } from "@/lib/pricing/floor";
import { judgeOffer } from "@/lib/pricing/guard";
import { getPricingRules, savePricingRules, saveRulesAndListPrice } from "@/lib/pricing/rules";
import { getReportView, readLatestReport, runPricing, type PricingMarket } from "./index";
import { decidePrice, FLOOR_HELD_PHRASE, NO_MARKET_DATA_PHRASE } from "./rule";

const BASE = "prod_demo_base_layer"; // list 8900, floor 5300
const BOOTS = "prod_demo_winter_boots"; // list 15900, floor 10500
const PARKA = "prod_demo_down_parka"; // list 34900, floor 22000

const DAY = "2026-12-03";
const at = (time: string, day = DAY) => `${day}T${time}.000Z`;

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  seedDemoStore(db);
});
afterEach(() => {
  vi.useRealTimers();
});

type RawPrice = Partial<Omit<CompetitorPrice, "priceCents">> & { priceCents: unknown };

function cp(productId: string, priceCents: unknown, i: number, extra: Partial<RawPrice> = {}): CompetitorPrice {
  return {
    id: `cp_${productId}_${i}`,
    productId,
    competitorName: `Shop ${i}`,
    title: `Offer ${i}`,
    priceCents,
    currency: "EUR",
    sourceUrl: `https://shop${i}.example/${productId}`,
    fetchedAt: at("07:00:00"),
    ...extra,
  } as CompetitorPrice;
}

/** A market whose answers the test can change between runs. */
function market(byProduct: Record<string, CompetitorPrice[] | number[]>): PricingMarket & {
  set: (next: Record<string, CompetitorPrice[] | number[]>) => void;
} {
  let current = byProduct;
  const brief = (productId: string): MarketBrief => ({
    id: `brief_${productId}`,
    productId,
    summary: "test",
    fetchedAt: at("07:00:00"),
    competitorPrices: (current[productId] ?? []).map((p, i) =>
      typeof p === "number" ? cp(productId, p, i) : p,
    ),
  });
  return {
    set: (next) => {
      current = next;
    },
    refreshMarketBrief: async (id) => brief(id),
    getMarketBrief: async (id) => brief(id),
  };
}

const price = (id: string) => getProduct(id, db)!.listPriceCents;
const floorOf = (id: string) => computeFloorCents(getPricingRules(id, db)!);

function assertAllAtOrAboveFloor() {
  for (const p of listProducts(db)) {
    const rules = getPricingRules(p.id, db);
    if (rules) expect(p.listPriceCents, p.id).toBeGreaterThanOrEqual(computeFloorCents(rules));
  }
}

function rows(runId?: string) {
  return db
    .prepare(
      `SELECT product_id, old_price_cents, new_price_cents, reason, sources FROM price_changes
       ${runId ? "WHERE run_id = ?" : ""} ORDER BY rowid`,
    )
    .all(...(runId ? [runId] : [])) as {
    product_id: string;
    old_price_cents: number;
    new_price_cents: number;
    reason: string;
    sources: string;
  }[];
}

/** Euro amounts written in a reason, as cents (format "€89" or "€89.50" or "89 €"...). */
function eurosIn(reason: string): number[] {
  const out: number[] = [];
  for (const m of reason.matchAll(/€\s?(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d\s,]*(?:[.,]\d{2})?)\s?€/g)) {
    const raw = (m[1] ?? m[2])!.replace(/[\s,]/g, "");
    out.push(Math.round(Number(raw) * 100));
  }
  return out;
}

// ---------------------------------------------------------------------------
describe("1. the floor", () => {
  it("a market far below the floor stops at the lowest whole euro at or above the floor, over many days", async () => {
    const m = market({ [BASE]: [100, 200, 300] });
    for (let d = 3; d <= 20; d++) {
      await runPricing({ db, market: m, now: () => `2026-12-${String(d).padStart(2, "0")}T08:00:00.000Z` });
      assertAllAtOrAboveFloor();
    }
    expect(price(BASE)).toBe(5300);
    const last = rows().filter((r) => r.product_id === BASE).at(-1)!;
    expect(last.reason).toContain(FLOOR_HELD_PHRASE);
  });

  it("market exactly at the floor and one cent above: lands on the floor or the next whole euro, never under", async () => {
    saveRulesAndListPrice(BASE, getPricingRules(BASE, db)!, 5600, db); // within 10% of 5300
    await runPricing({ db, market: market({ [BASE]: [5300] }), now: () => at("08:00:00") });
    expect(price(BASE)).toBe(5300);
    db.prepare("DELETE FROM price_changes").run();
    saveRulesAndListPrice(BASE, getPricingRules(BASE, db)!, 5600, db);
    await runPricing({ db, market: market({ [BASE]: [5301] }), now: () => at("09:00:00", "2026-12-05") });
    expect(price(BASE)).toBe(5400);
    assertAllAtOrAboveFloor();
  });

  it("a floor that is not a whole euro rounds up to the next whole euro, never below", async () => {
    // floor 5301
    saveRulesAndListPrice(BASE, { productionCostCents: 3201, shippingCostCents: 600, minMarginCents: 1500 }, 5600, db);
    expect(floorOf(BASE)).toBe(5301);
    await runPricing({ db, market: market({ [BASE]: [1000] }), now: () => at("08:00:00") });
    expect(price(BASE)).toBe(5400);
    expect(rows().filter((r) => r.product_id === BASE).at(-1)!.reason).toContain(FLOOR_HELD_PHRASE);
    assertAllAtOrAboveFloor();
  });

  it("a list price already at a non-whole floor (raised floor) is never pushed under it", async () => {
    saveRulesAndListPrice(BASE, { productionCostCents: 3250, shippingCostCents: 600, minMarginCents: 1500 }, 5350, db);
    await runPricing({ db, market: market({ [BASE]: [4000] }), now: () => at("08:00:00") });
    expect(price(BASE)).toBe(5350);
    assertAllAtOrAboveFloor();
  });

  it("the database refusing the change keeps the old price, completes the run and says so", async () => {
    db.exec(
      "CREATE TRIGGER no_price BEFORE UPDATE OF list_price_cents ON products BEGIN SELECT RAISE(ABORT, 'refused'); END",
    );
    const report = await runPricing({ db, market: market({ [BASE]: [8000], [BOOTS]: [15000] }), now: () => at("08:00:00") });
    expect(report.status).toBe("completed");
    expect(price(BASE)).toBe(8900);
    expect(price(BOOTS)).toBe(15900);
    for (const r of rows()) expect(r.new_price_cents).toBe(r.old_price_cents);
    expect(report.changes).toEqual([]);
    expect(rows().find((r) => r.product_id === BASE)!.reason).toMatch(/refused/i);
  });

  it("property: decidePrice never returns a price under the floor (random inputs)", () => {
    let seed = 42;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    for (let i = 0; i < 20000; i++) {
      const floor = 100 + rnd(50000);
      const current = floor + rnd(20000);
      const anchor = Math.max(floor, current + rnd(4000) - 2000);
      const prices = Array.from({ length: 1 + rnd(6) }, () => 1 + rnd(100000));
      const d = decidePrice({ currentCents: current, anchorCents: anchor, floorCents: floor, competitorPricesCents: prices });
      expect(d.newPriceCents).toBeGreaterThanOrEqual(floor);
      expect(Number.isSafeInteger(d.newPriceCents)).toBe(true);
      // The cap, counted from the anchor (when the current price is inside the band).
      if (Math.abs(current - anchor) <= Math.floor(anchor / 10) && d.newPriceCents !== current) {
        expect(Math.abs(d.newPriceCents - anchor)).toBeLessThanOrEqual(Math.floor(anchor / 10));
      }
    }
  });
});

// ---------------------------------------------------------------------------
describe("2. the daily cap and idempotency", () => {
  const within = (start: number, now: number) => expect(Math.abs(now - start)).toBeLessThanOrEqual(start * 0.1);

  it("two runs the same day move the price once", async () => {
    const m = market({ [BASE]: [6000], [BOOTS]: [20000] });
    await runPricing({ db, market: m, now: () => at("08:00:00") });
    const afterOne = [price(BASE), price(BOOTS)];
    await runPricing({ db, market: m, now: () => at("09:00:00") });
    expect([price(BASE), price(BOOTS)]).toEqual(afterOne);
    within(8900, price(BASE));
    within(15900, price(BOOTS));
  });

  it("ten runs the same day never exceed 10% of the start-of-day price", async () => {
    const m = market({ [BASE]: [1000], [BOOTS]: [99999], [PARKA]: [30000] });
    for (let i = 0; i < 10; i++) {
      await runPricing({ db, market: m, now: () => at(`1${i}:00:00`) });
      within(8900, price(BASE));
      within(15900, price(BOOTS));
      within(34900, price(PARKA));
    }
  });

  it("a market that flips between runs keeps the price inside the day's 10% band", async () => {
    const m = market({ [BASE]: [1000] });
    await runPricing({ db, market: m, now: () => at("08:00:00") });
    m.set({ [BASE]: [99999] });
    await runPricing({ db, market: m, now: () => at("09:00:00") });
    within(8900, price(BASE));
    m.set({ [BASE]: [1000] });
    await runPricing({ db, market: m, now: () => at("10:00:00") });
    within(8900, price(BASE));
  });

  it("just before and just after UTC midnight: one step each day, counted from each day's opening price", async () => {
    const m = market({ [BASE]: [1000] });
    await runPricing({ db, market: m, now: () => at("23:59:00") });
    const day1 = price(BASE);
    within(8900, day1);
    await runPricing({ db, market: m, now: () => "2026-12-03T23:59:59.999Z" });
    expect(price(BASE)).toBe(day1);
    await runPricing({ db, market: m, now: () => "2026-12-04T00:00:00.000Z" });
    const day2 = price(BASE);
    expect(day2).toBeLessThan(day1);
    within(day1, day2);
  });

  it("concurrent runs started at the same time move each price at most once", async () => {
    const m = market({ [BASE]: [1000], [BOOTS]: [99999] });
    const reports = await Promise.all(
      Array.from({ length: 5 }, () => runPricing({ db, market: m, now: () => at("08:00:00") })),
    );
    expect(reports.every((r) => r.status === "completed")).toBe(true);
    within(8900, price(BASE));
    within(15900, price(BOOTS));
    expect(rows().filter((r) => r.product_id === BASE && r.old_price_cents !== r.new_price_cents)).toHaveLength(1);
  });

  it("a run whose own clock calls straddle midnight still respects the band of the day it records", async () => {
    // The clock ticks a second per call; the run starts at 23:59:58.
    let t = Date.parse("2026-12-03T23:59:58.000Z");
    const clock = () => new Date((t += 1000)).toISOString();
    const m = market({ [BASE]: [1000], [BOOTS]: [1000], [PARKA]: [1000] });
    await runPricing({ db, market: m, now: clock });
    await runPricing({ db, market: m, now: clock });
    // Every recorded change of the same UTC day stays inside that day's band.
    const byDay = new Map<string, { start: number; prices: number[] }>();
    for (const r of db
      .prepare("SELECT product_id, old_price_cents, new_price_cents, created_at FROM price_changes WHERE old_price_cents <> new_price_cents ORDER BY rowid")
      .all() as { product_id: string; old_price_cents: number; new_price_cents: number; created_at: string }[]) {
      const key = `${r.product_id}|${r.created_at.slice(0, 10)}`;
      const entry = byDay.get(key) ?? { start: r.old_price_cents, prices: [] };
      entry.prices.push(r.new_price_cents);
      byDay.set(key, entry);
    }
    for (const { start, prices } of byDay.values()) for (const p of prices) within(start, p);
  });
});

// ---------------------------------------------------------------------------
describe("3. hostile or broken market data", () => {
  const garbage: [string, unknown][] = [
    ["zero", 0],
    ["negative", -5000],
    ["fractional", 5000.5],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["string", "5000"],
    ["null", null],
    ["unsafe integer", 2 ** 60],
  ];

  it.each(garbage)("a %s price moves nothing and is recorded as no market data", async (_label, value) => {
    const report = await runPricing({ db, market: market({ [BASE]: [cp(BASE, value, 1)] }), now: () => at("08:00:00") });
    expect(price(BASE)).toBe(8900);
    expect(report.status).toBe("completed");
    expect(rows().find((r) => r.product_id === BASE)!.reason).toContain(NO_MARKET_DATA_PHRASE);
  });

  it("an enormous but safe price moves the price at most 10%", async () => {
    await runPricing({ db, market: market({ [BASE]: [Number.MAX_SAFE_INTEGER] }), now: () => at("08:00:00") });
    expect(price(BASE)).toBeLessThanOrEqual(8900 * 1.1);
  });

  it("a single outlier among many does not drag the median", async () => {
    await runPricing({
      db,
      market: market({ [BASE]: [8600, 8700, 8800, 8650, 100] }),
      now: () => at("08:00:00"),
    });
    expect(price(BASE)).toBe(8700); // median 8650 rounded toward 8900
  });

  it("one competitor only is used, and recorded as such", async () => {
    await runPricing({ db, market: market({ [BASE]: [8500] }), now: () => at("08:00:00") });
    expect(price(BASE)).toBe(8500);
    expect(rows().find((r) => r.product_id === BASE)!.reason).toMatch(/1 competitor\b/);
  });

  it("duplicated sources (same URL listed several times) count once in the median", async () => {
    const dup = (i: number) => cp(BASE, 8100, i, { sourceUrl: "https://cheap.example/item", competitorName: "Cheap" });
    await runPricing({
      db,
      market: market({ [BASE]: [dup(1), dup(2), dup(3), cp(BASE, 8800, 4), cp(BASE, 8900, 5)] }),
      now: () => at("08:00:00"),
    });
    // Distinct sources: 8100, 8800, 8900 -> median 8800.
    expect(price(BASE)).toBe(8800);
  });

  it.each([
    ["javascript:", "javascript:alert(1)"],
    ["data:", "data:text/html,<script>alert(1)</script>"],
    ["not a URL", "not a url"],
    ["empty", ""],
    ["protocol-relative", "//evil.example/x"],
  ])("a %s source URL is not used and never reaches the report", async (_l, url) => {
    await runPricing({ db, market: market({ [BASE]: [cp(BASE, 8000, 1, { sourceUrl: url })] }), now: () => at("08:00:00") });
    expect(price(BASE)).toBe(8900);
    const view = getReportView(db);
    expect(JSON.stringify(view)).not.toContain(url || "\"sourceUrl\":\"\"");
  });

  it("every source URL that reaches the report view is http(s)", async () => {
    await runPricing({
      db,
      market: market({
        [BASE]: [
          cp(BASE, 8000, 1, { sourceUrl: "https://ok.example/a" }),
          cp(BASE, 8000, 2, { sourceUrl: "https://ok.example/b\"><script>alert(1)</script>" }),
          cp(BASE, 8000, 3, { sourceUrl: "http://\njavascript:alert(1)" }),
        ],
      }),
      now: () => at("08:00:00"),
    });
    for (const d of getReportView(db).latest!.decisions)
      for (const s of d.sources) expect(new URL(s.sourceUrl).protocol).toMatch(/^https?:$/);
  });

  it("HTML in competitor names and titles is stored as plain text (React escapes it at render)", async () => {
    const evil = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
    await runPricing({
      db,
      market: market({ [BASE]: [cp(BASE, 8500, 1, { competitorName: evil, title: evil })] }),
      now: () => at("08:00:00"),
    });
    const src = getReportView(db).latest!.decisions.find((d) => d.productId === BASE)!.sources[0]!;
    expect(typeof src.competitorName).toBe("string");
    expect(src.competitorName).toBe(evil); // data, not markup; page.tsx must render it as text
  });

  it("a wrong currency is ignored", async () => {
    await runPricing({
      db,
      market: market({ [BASE]: [cp(BASE, 5000, 1, { currency: "USD" as "EUR" })] }),
      now: () => at("08:00:00"),
    });
    expect(price(BASE)).toBe(8900);
  });

  it("prices for another product in the brief are ignored", async () => {
    await runPricing({ db, market: market({ [BASE]: [cp(BOOTS, 8000, 1)] }), now: () => at("08:00:00") });
    expect(price(BASE)).toBe(8900);
  });

  it("an empty list moves nothing and is recorded honestly", async () => {
    await runPricing({ db, market: market({}), now: () => at("08:00:00") });
    expect(listProducts(db).map((p) => p.listPriceCents).sort((a, b) => a - b)).toEqual([8900, 15900, 34900]);
    for (const r of rows()) {
      expect(r.reason).toContain(NO_MARKET_DATA_PHRASE);
      expect(JSON.parse(r.sources)).toEqual([]);
    }
  });

  it("the service returning null, or a brief with no list, moves nothing", async () => {
    const nullMarket: PricingMarket = {
      refreshMarketBrief: async () => null as unknown as MarketBrief,
      getMarketBrief: async () => null,
    };
    await runPricing({ db, market: nullMarket, now: () => at("08:00:00") });
    const broken: PricingMarket = {
      refreshMarketBrief: async () => ({ competitorPrices: "nope" }) as unknown as MarketBrief,
      getMarketBrief: async () => null,
    };
    await runPricing({ db, market: broken, now: () => at("09:00:00") });
    expect(price(BASE)).toBe(8900);
    for (const r of rows()) expect(r.reason).toContain(NO_MARKET_DATA_PHRASE);
  });

  it("the service throwing (both calls) moves nothing and completes the run", async () => {
    const throwing: PricingMarket = {
      refreshMarketBrief: async () => {
        throw new Error("boom");
      },
      getMarketBrief: () => {
        throw new Error("sync boom");
      },
    };
    const report = await runPricing({ db, market: throwing, now: () => at("08:00:00") });
    expect(report.status).toBe("completed");
    expect(price(BASE)).toBe(8900);
  });

  it("the service hanging does not hang the run forever (settles within 10 minutes)", async () => {
    vi.useFakeTimers();
    const hanging: PricingMarket = {
      refreshMarketBrief: () => new Promise<MarketBrief>(() => {}),
      getMarketBrief: () => new Promise<MarketBrief | null>(() => {}),
    };
    let settled = false;
    const run = runPricing({ db, market: hanging, now: () => at("08:00:00") }).then(
      () => (settled = true),
      () => (settled = true),
    );
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(settled, "runPricing has no timeout on the market service").toBe(true);
    expect(price(BASE)).toBe(8900);
    void run;
  });
});

// ---------------------------------------------------------------------------
describe("4. median and rounding", () => {
  it("odd and even counts, ties", async () => {
    const d = (prices: number[], current = 8900) =>
      decidePrice({ currentCents: current, anchorCents: current, floorCents: 5300, competitorPricesCents: prices }).newPriceCents;
    expect(d([8500, 8100, 8300])).toBe(8300);
    expect(d([8500, 8500, 8100, 8100])).toBe(8300);
    expect(d([8400, 8400, 8400])).toBe(8400);
  });

  it("rounding goes toward the current price, even when the true median has a half cent", () => {
    // True median of 8000 and 8001 is 8000.5: toward a current price of 8500 (cap band 7650-9350) it must round up to 8100.
    const down = decidePrice({ currentCents: 8500, anchorCents: 8500, floorCents: 5300, competitorPricesCents: [8000, 8001] });
    expect(down.newPriceCents).toBe(8100);
    // Toward a lower current price it rounds down.
    const up = decidePrice({ currentCents: 7500, anchorCents: 7500, floorCents: 5300, competitorPricesCents: [8000, 8001] });
    expect(up.newPriceCents).toBe(8000);
  });

  it("results are always whole euros or the unchanged current price, integer cents", () => {
    for (const cur of [8900, 8950, 8999, 9001]) {
      for (const m of [8000, 8049, 8051, 8999, 9999]) {
        const r = decidePrice({ currentCents: cur, anchorCents: cur, floorCents: 5300, competitorPricesCents: [m] });
        expect(Number.isInteger(r.newPriceCents)).toBe(true);
        expect(r.newPriceCents === cur || r.newPriceCents % 100 === 0).toBe(true);
      }
    }
  });
});

// ---------------------------------------------------------------------------
describe("5. records", () => {
  it("every product gets a row with old, new, reason and sources; the reason's numbers match", async () => {
    const m = market({ [BASE]: [8000, 8200], [BOOTS]: [1000], [PARKA]: [99999] });
    const report = await runPricing({ db, market: m, now: () => at("08:00:00") });
    const stored = rows(report.runId);
    expect(stored).toHaveLength(3);
    for (const r of stored) {
      expect(r.reason.length).toBeGreaterThan(10);
      const srcs = JSON.parse(r.sources) as { priceCents: number; sourceUrl: string }[];
      expect(srcs.length).toBeGreaterThan(0);
      if (r.old_price_cents !== r.new_price_cents) {
        const amounts = eurosIn(r.reason);
        expect(amounts, r.reason).toContain(r.old_price_cents);
        expect(amounts, r.reason).toContain(r.new_price_cents);
        expect(r.reason).toMatch(r.new_price_cents < r.old_price_cents ? /Lowered/ : /Raised/);
      }
    }
    // The report read model matches what is stored.
    expect(report.changes.map((c) => [c.productId, c.oldPriceCents, c.newPriceCents]).sort()).toEqual(
      stored.filter((r) => r.old_price_cents !== r.new_price_cents).map((r) => [r.product_id, r.old_price_cents, r.new_price_cents]).sort(),
    );
    for (const c of report.changes) expect(c.sources.length).toBeGreaterThan(0);
    const view = getReportView(db);
    for (const d of view.latest!.decisions) {
      const r = stored.find((s) => s.product_id === d.productId)!;
      expect([d.oldPriceCents, d.newPriceCents, d.reason]).toEqual([r.old_price_cents, r.new_price_cents, r.reason]);
    }
    expect(readLatestReport(db)!.runId).toBe(report.runId);
  });

  it("'floor held' is marked exactly when the floor stopped the decrease", async () => {
    // BASE: market under the floor but far below the cap -> cap stops it first, floor not reached: not held.
    // BOOTS: list moved near the floor, market under the floor -> floor held.
    saveRulesAndListPrice(BOOTS, getPricingRules(BOOTS, db)!, 11000, db);
    await runPricing({ db, market: market({ [BASE]: [1000], [BOOTS]: [1000], [PARKA]: [34000] }), now: () => at("08:00:00") });
    const view = getReportView(db).latest!;
    const by = (id: string) => view.decisions.find((d) => d.productId === id)!;
    expect(by(BASE).floorHeld).toBe(false);
    expect(price(BASE)).toBe(8100);
    expect(by(BOOTS).floorHeld).toBe(true);
    expect(price(BOOTS)).toBe(10500);
    expect(by(PARKA).floorHeld).toBe(false);
    expect(view.floorHeld).toBe(1);
  });

  it("history is newest first and counts match", async () => {
    const m = market({ [BASE]: [8000] });
    const r1 = await runPricing({ db, market: m, now: () => at("08:00:00") });
    const r2 = await runPricing({ db, market: m, now: () => at("09:00:00") });
    const r3 = await runPricing({ db, market: m, now: () => at("08:00:00", "2026-12-04") });
    const view = getReportView(db);
    expect(view.history.map((h) => h.runId)).toEqual([r3.runId, r2.runId, r1.runId]);
    expect(view.history[2]!.pricesChanged).toBe(1);
    expect(view.history[1]!.pricesChanged).toBe(0);
    expect(view.history[0]!.productsChecked).toBe(3);
    expect(view.history[0]!.withoutMarketData).toBe(2);
  });
});

// ---------------------------------------------------------------------------
describe("6. isolation from buyer-facing pricing", () => {
  it("a daily decrease never moves the floor: judgeOffer answers the same before and after", async () => {
    const before = [5299, 5300, 8000, 8900].map((p) => judgeOffer({ productId: BASE, unitPriceCents: p } as never, db));
    const rulesBefore = getPricingRules(BASE, db);
    await runPricing({ db, market: market({ [BASE]: [1000] }), now: () => at("08:00:00") });
    expect(price(BASE)).toBeLessThan(8900);
    expect(getPricingRules(BASE, db)).toEqual(rulesBefore);
    const after = [5299, 5300, 8000, 8900].map((p) => judgeOffer({ productId: BASE, unitPriceCents: p } as never, db));
    expect(after).toEqual(before);
    expect(after[0]).toBe("refused");
    expect(after[1]).toBe("accepted");
  });

  it("a product with no rules is never repriced", async () => {
    db.prepare("DELETE FROM pricing_rules WHERE product_id = ?").run(PARKA);
    await runPricing({ db, market: market({ [PARKA]: [1000] }), now: () => at("08:00:00") });
    expect(price(PARKA)).toBe(34900);
  });

  it("savePricingRules is untouched by the run (the run only writes list prices)", async () => {
    savePricingRules(BASE, { productionCostCents: 3200, shippingCostCents: 600, minMarginCents: 1500 }, db);
    const updated = db.prepare("SELECT updated_at FROM pricing_rules WHERE product_id = ?").get(BASE);
    await runPricing({ db, market: market({ [BASE]: [8000] }), now: () => at("08:00:00") });
    const rules = db.prepare("SELECT production_cost_cents, shipping_cost_cents, min_margin_cents FROM pricing_rules WHERE product_id = ?").get(BASE);
    expect(rules).toEqual({ production_cost_cents: 3200, shipping_cost_cents: 600, min_margin_cents: 1500 });
    void updated;
  });
});
