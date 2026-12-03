/**
 * OWNER: issue #3, daily pricing job, report and run-now button.
 *
 * The job: for each product, ask the market service (#2) for competitor
 * prices, decide a list price with the rule in ./rule.ts, apply it through the
 * foundation (`saveRulesAndListPrice`), and record what was decided and why in
 * `pricing_runs` and `price_changes`.
 *
 * One `price_changes` row is written per product checked, changed or not
 * (old price = new price when nothing moved), so that "no market data" and
 * "the floor held" are on record. The contract's `PricingReport.changes` only
 * lists the rows where the price really moved.
 *
 * Competitor prices come only from the market service. When it is not built
 * yet, fails or finds nothing, the product is recorded as "no market data" and
 * its price does not move. No price is ever invented here.
 *
 * MERCHANT ONLY: this folder reads the floor. Buyer-facing code must not import it.
 * The exported shape is `DailyPricingService` in src/lib/contract.ts.
 */
import "server-only";
import * as marketFeature from "@/features/market";
import type {
  Cents,
  CompetitorPrice,
  DailyPricingService,
  Deal,
  MarketBrief,
  MarketService,
  PriceChange,
  PricingReport,
  PricingRunStatus,
} from "@/lib/contract";
import { isCreemCheckoutUrl } from "@/lib/creem-checkout-url";
import { getDb, newId, nowIso, type Db } from "@/lib/db";
import { getProduct, listProducts } from "@/lib/db/products";
import { NotImplementedError } from "@/lib/http";
import { computeFloorCents } from "@/lib/pricing/floor";
import { getPricingRules, saveRulesAndListPrice } from "@/lib/pricing/rules";
import { formatEuro } from "./format";
import {
  decidePrice,
  FLOOR_HELD_PHRASE,
  medianCents,
  NO_MARKET_DATA_PHRASE,
  PRICING_RULE_SENTENCE,
  roundDownToClean,
} from "./rule";
import type { ProductDeals, ProductDecision, ReportView, RunSummary, StoredSource } from "./view";

export type { ProductDeals, ProductDecision, ReportView, RunSummary, StoredSource } from "./view";
export { PRICING_RULE_SENTENCE } from "./rule";

/** The part of the market service (#2) the job needs. Injectable: tests pass a fake. */
export type PricingMarket = Pick<MarketService, "refreshMarketBrief" | "getMarketBrief">;

export interface PricingDeps {
  db?: Db;
  market?: PricingMarket;
  /** The clock, UTC ISO 8601. */
  now?: () => string;
}

/** Deals needed on a product before the report recommends a price from them. */
export const MIN_DEALS_FOR_RECOMMENDATION = 3;

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

interface MarketAnswer {
  prices: CompetitorPrice[];
  /** Set when there is no usable price: the honest reason, for the report. */
  missing: string | null;
  /** True when the live search failed and the cached brief was used instead. */
  cached: boolean;
}

/** How long one market call may take before the product is recorded as "no market data". */
export const MARKET_TIMEOUT_MS = 20_000;
/** The cached brief is local: it gets a short wait. */
const CACHED_BRIEF_TIMEOUT_MS = 5_000;
/** A run still marked "running" after this long has crashed: it is closed as failed. */
const STALE_RUN_MS = 2 * 60_000;

class MarketTimeoutError extends Error {}

/** Resolves like `call()`, or rejects with MarketTimeoutError after `ms`. Never hangs. */
function withTimeout<T>(call: () => Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new MarketTimeoutError("The market search timed out.")), ms);
    Promise.resolve()
      .then(call)
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
}

/** The same page listed twice is one source: host without www, no fragment, no trailing slash. */
function sourceKey(sourceUrl: string): string {
  try {
    const url = new URL(sourceUrl);
    const path = url.pathname.replace(/\/+$/, "");
    return `${url.host.toLowerCase().replace(/^www\./, "")}${path}${url.search}`;
  } catch {
    return sourceUrl;
  }
}

function usablePrices(productId: string, brief: MarketBrief | null): CompetitorPrice[] {
  if (!brief || !Array.isArray(brief.competitorPrices)) return [];
  const valid = brief.competitorPrices.filter(
    (price) =>
      price.productId === productId &&
      Number.isSafeInteger(price.priceCents) &&
      price.priceCents > 0 &&
      price.currency === "EUR" &&
      typeof price.sourceUrl === "string" &&
      /^https?:\/\/./.test(price.sourceUrl),
  );
  // One price per source page, the most recently fetched, so a repeated page cannot skew the median.
  const bySource = new Map<string, CompetitorPrice>();
  for (const price of valid) {
    const key = sourceKey(price.sourceUrl);
    const kept = bySource.get(key);
    if (!kept || String(price.fetchedAt) > String(kept.fetchedAt)) bySource.set(key, price);
  }
  return [...bySource.values()];
}

async function askMarket(market: PricingMarket, productId: string): Promise<MarketAnswer> {
  let brief: MarketBrief | null = null;
  let cached = false;
  let failure: unknown = null;
  try {
    brief = await withTimeout(() => market.refreshMarketBrief(productId), MARKET_TIMEOUT_MS);
  } catch (error) {
    failure = error;
    try {
      brief = await withTimeout(() => market.getMarketBrief(productId), CACHED_BRIEF_TIMEOUT_MS);
      cached = brief !== null;
    } catch {
      brief = null;
    }
  }
  const prices = usablePrices(productId, brief);
  if (prices.length > 0) return { prices, missing: null, cached };
  let why = "no competitor price was found";
  if (failure instanceof NotImplementedError) why = "the market search is not connected yet";
  else if (failure instanceof MarketTimeoutError) why = "the market search timed out";
  else if (failure !== null) why = "the market search failed";
  return { prices, cached: false, missing: `${NO_MARKET_DATA_PHRASE}: ${why}, so the price was left unchanged.` };
}

/**
 * The price the day's 10% is counted from: the list price before today's first
 * automatic change, or the price the merchant set by hand later in the day.
 * A hand change shows as a price that no recorded change explains.
 */
function anchorPriceToday(db: Db, productId: string, now: string, currentCents: Cents): Cents {
  const changes = db
    .prepare(
      `SELECT old_price_cents, new_price_cents FROM price_changes
       WHERE product_id = ? AND old_price_cents <> new_price_cents AND substr(created_at, 1, 10) = ?
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(productId, now.slice(0, 10)) as { old_price_cents: number; new_price_cents: number }[];
  let anchor = currentCents;
  let expected: Cents | null = null;
  for (const change of changes) {
    if (expected === null || change.old_price_cents !== expected) anchor = change.old_price_cents;
    expected = change.new_price_cents;
  }
  return expected !== null && expected !== currentCents ? currentCents : anchor;
}

/** Close runs left "running" by a crash, so the report never shows one forever. */
function closeStaleRuns(db: Db, now: string): void {
  const limit = new Date(Date.parse(now) - STALE_RUN_MS).toISOString();
  db.prepare(
    "UPDATE pricing_runs SET status = 'failed', finished_at = ? WHERE status = 'running' AND started_at < ?",
  ).run(now, limit);
}

function toSources(prices: CompetitorPrice[]): StoredSource[] {
  return prices.map((price) => ({
    competitorName: price.competitorName,
    priceCents: price.priceCents,
    sourceUrl: price.sourceUrl,
    fetchedAt: price.fetchedAt,
    title: price.title,
  }));
}

/** Run the pricing job once. Pressing it twice in a row moves each price once. */
export async function runPricing(deps: PricingDeps = {}): Promise<PricingReport> {
  const db = deps.db ?? getDb();
  const market = deps.market ?? marketFeature;
  const now = deps.now ?? nowIso;

  const runId = newId("run");
  const startedAt = now();
  closeStaleRuns(db, startedAt);
  db.prepare("INSERT INTO pricing_runs (id, status, started_at) VALUES (?, 'running', ?)").run(runId, startedAt);

  try {
    const products = listProducts(db);
    const answers = await Promise.all(products.map((product) => askMarket(market, product.id)));

    const record = db.prepare(
      `INSERT INTO price_changes (id, run_id, product_id, old_price_cents, new_price_cents, reason, sources, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    products.forEach((listed, index) => {
      const answer = answers[index];
      if (!answer) return;
      // Read the price again: the merchant may have saved a new one while the market was searched.
      const product = getProduct(listed.id, db);
      if (!product) return;
      const at = now();
      const oldPriceCents = product.listPriceCents;
      let newPriceCents = oldPriceCents;
      let reason: string;

      if (answer.missing !== null) {
        reason = answer.missing;
      } else {
        const rules = getPricingRules(product.id, db);
        const decision = decidePrice({
          currentCents: oldPriceCents,
          anchorCents: anchorPriceToday(db, product.id, at, oldPriceCents),
          floorCents: rules ? computeFloorCents(rules) : null,
          competitorPricesCents: answer.prices.map((price) => price.priceCents),
        });
        reason = decision.reason;
        if (answer.cached) reason += " Based on the cached market brief: the live search failed.";
        if (rules && decision.newPriceCents !== oldPriceCents) {
          try {
            saveRulesAndListPrice(product.id, rules, decision.newPriceCents, db);
            newPriceCents = decision.newPriceCents;
          } catch {
            // The database is the last line of defence (a price under the floor is refused).
            reason = `The database refused ${formatEuro(decision.newPriceCents)} for this product, so the price was left unchanged at ${formatEuro(oldPriceCents)}.`;
          }
        }
      }

      record.run(
        newId("chg"),
        runId,
        product.id,
        oldPriceCents,
        newPriceCents,
        reason,
        JSON.stringify(toSources(answer.prices)),
        at,
      );
    });

    db.prepare("UPDATE pricing_runs SET status = 'completed', finished_at = ? WHERE id = ?").run(now(), runId);
  } catch (error) {
    db.prepare("UPDATE pricing_runs SET status = 'failed', finished_at = ? WHERE id = ?").run(now(), runId);
    throw error;
  }

  return readReport(db, runId)!;
}

// ---------------------------------------------------------------------------
// Reading the report
// ---------------------------------------------------------------------------

interface RunRow {
  id: string;
  status: PricingRunStatus;
  started_at: string;
  finished_at: string | null;
}

interface ChangeRow {
  id: string;
  run_id: string;
  product_id: string;
  product_name: string;
  old_price_cents: number;
  new_price_cents: number;
  reason: string;
  sources: string;
  created_at: string;
}

interface DealRow {
  id: string;
  negotiation_id: string;
  product_id: string;
  quantity: number;
  agreed_price_cents: number;
  concessions: string;
  status: "pending" | "paid";
  checkout_url: string | null;
  created_at: string;
  paid_at: string | null;
}

function parseSources(json: string): StoredSource[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? (value as StoredSource[]) : [];
  } catch {
    return [];
  }
}

function runRows(db: Db): RunRow[] {
  return db
    .prepare("SELECT id, status, started_at, finished_at FROM pricing_runs ORDER BY started_at DESC, rowid DESC")
    .all() as RunRow[];
}

function changeRows(db: Db, runId: string): ChangeRow[] {
  return db
    .prepare(
      `SELECT c.id, c.run_id, c.product_id, p.name AS product_name, c.old_price_cents, c.new_price_cents,
              c.reason, c.sources, c.created_at
       FROM price_changes c JOIN products p ON p.id = c.product_id
       WHERE c.run_id = ? ORDER BY p.name, c.rowid`,
    )
    .all(runId) as ChangeRow[];
}

function dealRows(db: Db): DealRow[] {
  return db
    .prepare(
      `SELECT d.id, d.negotiation_id, n.product_id, d.quantity, d.agreed_price_cents, d.concessions, d.status,
              d.checkout_url, d.created_at, d.paid_at
       FROM deals d JOIN negotiations n ON n.id = d.negotiation_id
       ORDER BY d.created_at DESC, d.rowid DESC`,
    )
    .all() as DealRow[];
}

function toDeal(row: DealRow): Deal {
  let concessions: Deal["concessions"] = [];
  try {
    const value: unknown = JSON.parse(row.concessions);
    if (Array.isArray(value)) concessions = value as Deal["concessions"];
  } catch {
    // An unreadable list is shown as no concession.
  }
  return {
    id: row.id,
    negotiationId: row.negotiation_id,
    productId: row.product_id,
    quantity: row.quantity,
    agreedPriceCents: row.agreed_price_cents,
    currency: "EUR",
    concessions,
    status: row.status,
    checkoutUrl: isCreemCheckoutUrl(row.checkout_url) ? row.checkout_url : null,
    createdAt: row.created_at,
    paidAt: row.paid_at,
  };
}

function summarize(run: RunRow, rows: ChangeRow[]): RunSummary {
  return {
    runId: run.id,
    status: run.status,
    startedAt: run.started_at,
    finishedAt: run.finished_at,
    productsChecked: rows.length,
    pricesChanged: rows.filter((row) => row.old_price_cents !== row.new_price_cents).length,
    floorHeld: rows.filter((row) => row.reason.includes(FLOOR_HELD_PHRASE)).length,
    withoutMarketData: rows.filter((row) => parseSources(row.sources).length === 0).length,
  };
}

/** The contract's report for one run, or null if the run does not exist. */
function readReport(db: Db, runId: string): PricingReport | null {
  const runs = runRows(db);
  const position = runs.findIndex((run) => run.id === runId);
  const run = runs[position];
  if (!run) return null;
  const previous = runs[position + 1];
  const rows = changeRows(db, runId);

  const competitorPrices: CompetitorPrice[] = rows.flatMap((row) =>
    parseSources(row.sources).map((source, index) => ({
      id: `${row.id}_${index}`,
      productId: row.product_id,
      competitorName: source.competitorName,
      title: source.title ?? "",
      priceCents: source.priceCents,
      currency: "EUR" as const,
      sourceUrl: source.sourceUrl,
      fetchedAt: source.fetchedAt,
    })),
  );

  const changes: PriceChange[] = rows
    .filter((row) => row.old_price_cents !== row.new_price_cents)
    .map((row) => ({
      id: row.id,
      runId: row.run_id,
      productId: row.product_id,
      oldPriceCents: row.old_price_cents,
      newPriceCents: row.new_price_cents,
      reason: row.reason,
      sources: parseSources(row.sources).map(({ competitorName, priceCents, sourceUrl, fetchedAt }) => ({
        competitorName,
        priceCents,
        sourceUrl,
        fetchedAt,
      })),
      createdAt: row.created_at,
    }));

  // What buyers accepted since the previous run started, up to this run's start.
  const acceptedDeals = dealRows(db)
    .filter((deal) => deal.created_at <= run.started_at && (!previous || deal.created_at > previous.started_at))
    .map(toDeal);

  return {
    runId: run.id,
    status: run.status,
    startedAt: run.started_at,
    finishedAt: run.finished_at,
    competitorPrices,
    changes,
    acceptedDeals,
  };
}

function recommend(
  productName: string,
  listPriceCents: Cents,
  floorCents: Cents | null,
  agreed: Cents[],
): { medianAgreedCents: Cents | null; recommendation: string | null } {
  const median = medianCents(agreed);
  if (median === null || agreed.length < MIN_DEALS_FOR_RECOMMENDATION) {
    return { medianAgreedCents: median, recommendation: null };
  }
  const deals = `${agreed.length} deals`;
  if (median >= listPriceCents) {
    return {
      medianAgreedCents: median,
      recommendation: `Buyers accept the list price: the median of ${deals} is ${formatEuro(median)}. Keep ${formatEuro(listPriceCents)}.`,
    };
  }
  const suggested = roundDownToClean(median);
  if (suggested >= listPriceCents || suggested < 100 || (floorCents !== null && suggested < floorCents)) {
    return { medianAgreedCents: median, recommendation: null };
  }
  const percentUnder = Math.round(((listPriceCents - median) * 100) / listPriceCents);
  return {
    medianAgreedCents: median,
    recommendation: `Recommended list price for ${productName}: ${formatEuro(suggested)}. Buyers settled at a median of ${formatEuro(median)} over ${deals}, ${percentUnder}% under today's ${formatEuro(listPriceCents)}; listing there would close the same sales without the negotiation.`,
  };
}

/** Everything the merchant's report page shows. Merchant only: it carries the floor. */
export function getReportView(db: Db = getDb()): ReportView {
  const runs = runRows(db);
  const history = runs.map((run) => summarize(run, changeRows(db, run.id)));

  const floorOf = (productId: string): Cents | null => {
    const rules = getPricingRules(productId, db);
    return rules ? computeFloorCents(rules) : null;
  };

  let latest: ReportView["latest"] = null;
  const latestSummary = history[0];
  if (latestSummary) {
    const decisions: ProductDecision[] = changeRows(db, latestSummary.runId).map((row) => {
      const sources = parseSources(row.sources);
      return {
        productId: row.product_id,
        productName: row.product_name,
        oldPriceCents: row.old_price_cents,
        newPriceCents: row.new_price_cents,
        reason: row.reason,
        sources,
        marketMedianCents: medianCents(sources.map((source) => source.priceCents)),
        floorHeld: row.reason.includes(FLOOR_HELD_PHRASE),
        floorCents: floorOf(row.product_id),
      };
    });
    latest = { ...latestSummary, decisions };
  }

  const allDeals = dealRows(db);
  const deals: ProductDeals[] = listProducts(db)
    .map((product) => {
      const own = allDeals.filter((deal) => deal.product_id === product.id);
      return {
        productId: product.id,
        productName: product.name,
        listPriceCents: product.listPriceCents,
        deals: own.map((deal) => ({
          dealId: deal.id,
          agreedPriceCents: deal.agreed_price_cents,
          quantity: deal.quantity,
          status: deal.status,
          createdAt: deal.created_at,
        })),
        ...recommend(
          product.name,
          product.listPriceCents,
          floorOf(product.id),
          own.map((deal) => deal.agreed_price_cents),
        ),
      };
    })
    .filter((entry) => entry.deals.length > 0);

  return { rule: PRICING_RULE_SENTENCE, latest, history, deals };
}

// ---------------------------------------------------------------------------
// The contract's service
// ---------------------------------------------------------------------------

export const runDailyPricing: DailyPricingService["runDailyPricing"] = () => runPricing();

export const getLatestReport: DailyPricingService["getLatestReport"] = async () => {
  const db = getDb();
  const latest = runRows(db)[0];
  return latest ? readReport(db, latest.id) : null;
};

/** The same, on a given database (tests). */
export function readLatestReport(db: Db): PricingReport | null {
  const latest = runRows(db)[0];
  return latest ? readReport(db, latest.id) : null;
}
