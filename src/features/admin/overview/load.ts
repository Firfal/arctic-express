/**
 * OWNER: issue #4 follow-up. Builds the merchant overview from the database.
 *
 * Pricing comes from the daily report (#3, `getReportView`): what the last run
 * decided per product, with the competitor prices Keenable found. Negotiations,
 * deals and payments come from the negotiation tables (#5, #8). A part with no
 * data yet (no run with market data, no negotiation) falls back to the sample
 * in ./data.ts, flagged in `sample` and logged in FAKES.md.
 *
 * MERCHANT ONLY: reads the floor. Never import this from buyer-facing code.
 */
import "server-only";
import { getReportView, PRICING_RULE_SENTENCE, type ProductDecision } from "@/features/daily-pricing";
import { getDb, type Db } from "@/lib/db";
import { getPricingRules } from "@/lib/pricing/rules";
import {
  SAMPLE_NEGOTIATIONS,
  SAMPLE_PRICING,
  type DealPoint,
  type Negotiation,
  type NegotiationState,
  type OverviewData,
  type PriceChange,
  type StoreInfo,
  type Tone,
} from "./data";

/** The merchant's time zone: every time on the page is shown in it. */
const TIME_ZONE = "Europe/Helsinki";
const DAY_MS = 86_400_000;

const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });
const dateFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, weekday: "long", day: "numeric", month: "long" });
const shortDateFmt = new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, month: "short", day: "numeric" });
const dayKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const weekdayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, weekday: "narrow" });

const time = (iso: string) => timeFmt.format(new Date(iso));
const dayKey = (ms: number) => dayKeyFmt.format(new Date(ms));

/** 8500 -> "€85", 8550 -> "€85.50". */
function euro(cents: number): string {
  const abs = Math.abs(cents);
  const rest = abs % 100;
  const whole = ((abs - rest) / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${cents < 0 ? "−" : ""}€${whole}${rest ? "." + String(rest).padStart(2, "0") : ""}`;
}

function signedEuro(cents: number): string {
  return cents === 0 ? "" : `${cents > 0 ? "+" : "−"}${euro(Math.abs(cents))}`;
}

function host(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

/** Whole days between `iso` and now, in the store's calendar. 0 = today. */
function ageDays(iso: string, now: number): number {
  const then = Date.parse(dayKey(Date.parse(iso)) + "T00:00:00Z");
  const today = Date.parse(dayKey(now) + "T00:00:00Z");
  return Math.max(0, Math.round((today - then) / DAY_MS));
}

function last7DayLetters(now: number): string[] {
  return Array.from({ length: 7 }, (_, i) => weekdayFmt.format(new Date(now - (6 - i) * DAY_MS)));
}

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------

function toneOf(decision: ProductDecision): Tone {
  if (decision.floorHeld) return "held";
  if (decision.newPriceCents < decision.oldPriceCents) return "lowered";
  if (decision.newPriceCents > decision.oldPriceCents) return "raised";
  return "unchanged";
}

const EYEBROW: Record<Tone, string> = {
  lowered: "Price lowered",
  raised: "Price raised",
  held: "Held at floor",
  unchanged: "Price unchanged",
};

function toPriceChange(decision: ProductDecision, at: string, db: Db): PriceChange {
  const rules = getPricingRules(decision.productId, db);
  const margin = rules ? decision.newPriceCents - rules.productionCostCents - rules.shippingCostCents : null;
  const tone = toneOf(decision);
  return {
    id: decision.productId,
    tone,
    product: decision.productName,
    eyebrow: `${EYEBROW[tone]} · ${time(at)}`,
    from: euro(decision.oldPriceCents),
    to: euro(decision.newPriceCents),
    delta: signedEuro(decision.newPriceCents - decision.oldPriceCents),
    marginPerSale: margin === null ? "—" : euro(margin),
    marketMedian: decision.marketMedianCents === null ? "—" : euro(decision.marketMedianCents),
    floor: decision.floorCents === null ? "—" : euro(decision.floorCents),
    why: decision.reason,
    sources: decision.sources.map((s) => ({ site: host(s.sourceUrl), price: euro(s.priceCents), url: s.sourceUrl })),
  };
}

interface HistoryRow {
  new_price_cents: number;
  sources: string;
  created_at: string;
}

/** The product's list price and market median at every run that had market data, in euros. */
function priceSeries(db: Db, decision: ProductDecision): OverviewData["priceSeries"] {
  const rows = db
    .prepare(
      `SELECT new_price_cents, sources, created_at FROM price_changes
       WHERE product_id = ? ORDER BY created_at ASC, rowid ASC`,
    )
    .all(decision.productId) as HistoryRow[];
  const points = rows
    .map((row) => {
      let prices: number[] = [];
      try {
        const parsed: unknown = JSON.parse(row.sources);
        if (Array.isArray(parsed)) prices = parsed.map((s: { priceCents?: unknown }) => Number(s.priceCents)).filter(Number.isFinite);
      } catch {
        // No usable sources: the point is skipped.
      }
      return { at: row.created_at, yours: row.new_price_cents, market: median(prices) };
    })
    .filter((p): p is { at: string; yours: number; market: number } => p.market !== null)
    .slice(-14);
  if (points.length === 0) return null;
  const first = points[0]!;
  // One run only: start the line at the price before it, so there is a line to draw.
  if (points.length === 1) points.unshift({ at: first.at, yours: decision.oldPriceCents, market: first.market });
  return {
    product: shortName(decision.productName),
    startLabel: shortDateFmt.format(new Date(first.at)),
    market: points.map((p) => p.market / 100),
    yours: points.map((p) => p.yours / 100),
  };
}

function loadPricing(db: Db) {
  const latest = getReportView(db).latest;
  const withMarket = latest?.decisions.filter((d) => d.sources.length > 0) ?? [];
  if (!latest || withMarket.length === 0) {
    return { ...SAMPLE_PRICING, sample: true, decisions: [] as ProductDecision[], runAt: "" };
  }

  const changes = latest.decisions.map((d) => toPriceChange(d, latest.startedAt, db));
  const moved = latest.decisions.find((d) => d.newPriceCents !== d.oldPriceCents && d.sources.length > 0);
  const hosts = new Set(withMarket.flatMap((d) => d.sources.map((s) => host(s.sourceUrl))));
  return {
    lastRunLabel: time(latest.startedAt),
    competitorsChecked: hosts.size,
    productsChecked: latest.decisions.length,
    changes,
    priceSeries: priceSeries(db, moved ?? withMarket[0]!),
    sample: false,
    decisions: latest.decisions,
    runAt: latest.startedAt,
  };
}

// ---------------------------------------------------------------------------
// Negotiations
// ---------------------------------------------------------------------------

interface NegotiationRow {
  id: string;
  buyer_kind: "human" | "agent";
  buyer_label: string | null;
  status: "open" | "agreed" | "paid" | "abandoned";
  created_at: string;
  product_name: string;
  list_price_cents: number;
  deal_quantity: number | null;
  deal_price_cents: number | null;
  deal_status: "pending" | "paid" | null;
  deal_concessions: string | null;
  deal_created_at: string | null;
  deal_paid_at: string | null;
}

interface MessageRow {
  role: "buyer" | "seller" | "system";
  kind: "text" | "checkout_link" | "payment_confirmed";
  text: string;
}

const CONCESSION_TEXT: Record<string, string> = {
  free_shipping: "free shipping",
  bundle: "a bundle",
  second_item: "a second item",
};

/** "Merino base layer" -> "Merino", "Arctic down parka" -> "Parka": the word a merchant would say. */
const DESCRIPTIVE = /^(insulated|arctic|winter|down|waterproof|warm|light|heavy|classic|new|the)$/i;
function shortName(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const first = words[0] ?? name;
  const word = DESCRIPTIVE.test(first) ? (words[words.length - 1] ?? first) : first;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function stateOf(row: NegotiationRow): NegotiationState {
  if (row.deal_status === "paid" || row.status === "paid") return "paid";
  if (row.deal_price_cents !== null || row.status === "agreed") return "agreed";
  if (row.status === "abandoned") return "closed";
  return "open";
}

function concessionsOf(row: NegotiationRow): string[] {
  try {
    const parsed: unknown = JSON.parse(row.deal_concessions ?? "[]");
    return Array.isArray(parsed) ? parsed.map((k) => CONCESSION_TEXT[String(k)] ?? String(k)) : [];
  } catch {
    return [];
  }
}

function clip(text: string, max = 56): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? one.slice(0, max - 1) + "…" : one;
}

function toNegotiation(row: NegotiationRow, messages: MessageRow[], now: number): Negotiation {
  const qty = row.deal_quantity ?? 1;
  const state = stateOf(row);
  const label = row.buyer_label ?? undefined;
  const when = ageDays(row.created_at, now) === 0 ? time(row.created_at) : shortDateFmt.format(new Date(row.created_at));
  const concessions = concessionsOf(row);

  const why: string[] = [];
  if (concessions.length) why.push(`Conceded ${concessions.join(", ")} before moving on price.`);
  if (row.deal_price_cents !== null) {
    why.push(`Closed at ${euro(row.deal_price_cents)} ×${qty}, list price ${euro(row.list_price_cents)}.`);
    why.push(state === "paid" ? "Paid through Creem." : "Waiting for payment on the Creem link.");
  } else {
    why.push(state === "open" ? "Still negotiating." : "No deal: the buyer left.");
  }

  const moments: Negotiation["moments"] = messages
    .filter((m) => m.role !== "seller")
    .map((m) => {
      if (m.kind === "checkout_link") return { text: `Deal ${euro(row.deal_price_cents ?? 0)} ×${qty} · Creem link`, verdict: "ok" as const, label: "sent" };
      if (m.kind === "payment_confirmed") return { text: "Payment confirmed by Creem", verdict: "ok" as const, label: "paid" };
      return { text: `“${clip(m.text)}”`, verdict: "nt" as const, label: "buyer" };
    })
    .slice(-5);

  return {
    id: row.id,
    buyer: row.buyer_kind === "agent" ? "Agent" : "Human",
    buyerDetail: label,
    product: `${shortName(row.product_name)} ×${qty}`,
    listPrice: row.deal_price_cents !== null ? euro(row.list_price_cents) : undefined,
    closedPrice: row.deal_price_cents !== null ? euro(row.deal_price_cents) : undefined,
    state,
    eyebrow: `Negotiation · ${when}`,
    title: row.buyer_kind === "agent" ? `Agent${label ? ` · ${label}` : ""}` : "Human buyer",
    subtitle: `${row.product_name} ×${qty}`,
    revenue: euro((row.deal_price_cents ?? 0) * qty),
    why: why.join(" "),
    moments,
  };
}

function loadNegotiations(db: Db, now: number) {
  const rows = db
    .prepare(
      `SELECT n.id, n.buyer_kind, n.buyer_label, n.status, n.created_at,
              p.name AS product_name, p.list_price_cents,
              d.quantity AS deal_quantity, d.agreed_price_cents AS deal_price_cents, d.status AS deal_status,
              d.concessions AS deal_concessions, d.created_at AS deal_created_at, d.paid_at AS deal_paid_at
       FROM negotiations n
       JOIN products p ON p.id = n.product_id
       LEFT JOIN deals d ON d.negotiation_id = n.id
       ORDER BY n.updated_at DESC, n.rowid DESC`,
    )
    .all() as NegotiationRow[];
  if (rows.length === 0) {
    return { ...SAMPLE_NEGOTIATIONS, revenueBars: { ...SAMPLE_NEGOTIATIONS.revenueBars, days: last7DayLetters(now) }, sample: true, rows };
  }

  const messagesOf = db.prepare(
    "SELECT role, kind, text FROM messages WHERE negotiation_id = ? ORDER BY created_at ASC, rowid ASC",
  );
  const negotiations = rows
    .slice(0, 5)
    .map((row) => toNegotiation(row, messagesOf.all(row.id) as MessageRow[], now));

  const dealRows = rows.filter((r) => r.deal_price_cents !== null && r.deal_created_at !== null);
  const deals: DealPoint[] = dealRows.map((r) => ({
    ageDays: ageDays(r.deal_created_at!, now),
    cents: r.deal_price_cents! * (r.deal_quantity ?? 1),
  }));

  const values = Array.from({ length: 7 }, (_, i) =>
    Math.round(deals.filter((d) => d.ageDays === 6 - i).reduce((sum, d) => sum + d.cents, 0) / 100),
  );

  const agents = rows.filter((r) => r.buyer_kind === "agent").length;
  const bundles = dealRows.filter((r) => (r.deal_quantity ?? 1) > 1 || (r.deal_concessions ?? "").includes("bundle")).length;
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.product_name, (counts.get(r.product_name) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "—";

  return {
    negotiations,
    deals,
    revenueBars: { values, days: last7DayLetters(now) },
    buyerTrends: [
      ["Multi-item deals", String(bundles)],
      ["Agent buyers", `${Math.round((agents * 100) / rows.length)}%`],
      ["Most negotiated", shortName(top)],
    ] as [string, string][],
    activity: [] as [string, string, string][],
    sample: false,
    rows,
  };
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

function loadStore(db: Db, keenableLive: boolean): { name: string; info: StoreInfo } {
  const row = db.prepare("SELECT id, name, url FROM stores ORDER BY created_at ASC LIMIT 1").get() as
    | { id: string; name: string; url: string }
    | undefined;
  const count = row
    ? (db.prepare("SELECT COUNT(*) AS n FROM products WHERE store_id = ?").get(row.id) as { n: number }).n
    : 0;
  const creemKey = process.env.CREEM_API_KEY ?? "";
  const creemBase = process.env.CREEM_API_BASE ?? "https://test-api.creem.io/v1";
  const provider = process.env.NEGOTIATION_MODEL_PROVIDER || "anthropic";
  return {
    name: row?.name ?? "Your store",
    info: {
      url: row?.url ?? "",
      productCount: count,
      currency: "EUR",
      timeZone: TIME_ZONE,
      rule: PRICING_RULE_SENTENCE,
      keenable: keenableLive ? "live" : "waiting",
      creem: !creemKey ? "off" : creemBase.includes("test-api") ? "test" : "live",
      sellerModel: provider === "anthropic" ? "Claude" : process.env.NEGOTIATION_MODEL_NAME || "Open model",
    },
  };
}

/** What the agent did today, from the run and the deals, oldest first. */
function buildActivity(
  pricing: ReturnType<typeof loadPricing>,
  nego: ReturnType<typeof loadNegotiations>,
  now: number,
): [string, string, string][] {
  const events: { at: string; line: [string, string, string] }[] = [];
  if (!pricing.sample) {
    events.push({ at: pricing.runAt, line: [time(pricing.runAt), "checked", `${pricing.competitorsChecked} competitors`] });
    for (const d of pricing.decisions) {
      if (d.floorHeld) events.push({ at: pricing.runAt, line: [time(pricing.runAt), "held", `${shortName(d.productName)} at floor`] });
      else if (d.newPriceCents !== d.oldPriceCents)
        events.push({ at: pricing.runAt, line: [time(pricing.runAt), "priced", `${shortName(d.productName)} ${euro(d.newPriceCents)}`] });
    }
  }
  if (!nego.sample) {
    for (const r of nego.rows) {
      if (r.deal_created_at && r.deal_price_cents !== null && ageDays(r.deal_created_at, now) === 0)
        events.push({
          at: r.deal_created_at,
          line: [time(r.deal_created_at), "closed", `${shortName(r.product_name)} ×${r.deal_quantity ?? 1} ${euro(r.deal_price_cents)}`],
        });
      if (r.deal_paid_at && ageDays(r.deal_paid_at, now) === 0)
        events.push({ at: r.deal_paid_at, line: [time(r.deal_paid_at), "paid", "via Creem"] });
    }
  }
  if (events.length === 0) return SAMPLE_NEGOTIATIONS.activity;
  return events
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-6)
    .map((e) => e.line);
}

export function loadOverview(db: Db = getDb(), now: number = Date.now()): OverviewData {
  const pricing = loadPricing(db);
  const nego = loadNegotiations(db, now);
  const store = loadStore(db, !pricing.sample);
  return {
    storeName: store.name,
    store: store.info,
    dateLabel: dateFmt.format(new Date(now)),
    lastRunLabel: pricing.lastRunLabel,
    competitorsChecked: pricing.competitorsChecked,
    productsChecked: pricing.productsChecked,
    changes: pricing.changes,
    priceSeries: pricing.priceSeries,
    negotiations: nego.negotiations,
    deals: nego.deals,
    revenueBars: nego.revenueBars,
    buyerTrends: nego.buyerTrends,
    activity: buildActivity(pricing, nego, now),
    sample: { pricing: pricing.sample, negotiations: nego.sample },
  };
}
