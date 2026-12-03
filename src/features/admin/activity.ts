/**
 * OWNER: issue #37. What the merchant sees happening: negotiations in progress
 * and sales, read from the database at every call. Read-only.
 *
 * MERCHANT ONLY: reads the costs to show the margin over the floor. Never
 * import this from buyer-facing code (ESLint blocks `features/admin`).
 *
 * Not in the database, so not shown: the last price on the table of an open
 * negotiation (offers live in the negotiation engine's process memory) and the
 * list price at the time of a deal (the current list price is used).
 */
import "server-only";
import type { BuyerKind, NegotiationChannel as Channel } from "@/lib/contract";
import { getDb, nowIso, type Db } from "@/lib/db";
import { computeFloorCents } from "@/lib/pricing/floor";
import {
  ACTIVE_WINDOW_MS,
  discountTenths,
  type AdminActivity,
  type OpenNegotiation,
  type Sale,
} from "./activity-types";

/** The merchant's time zone: "today" is a day in it. */
const TIME_ZONE = "Europe/Helsinki";
const dayKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const dayKey = (iso: string) => dayKeyFmt.format(new Date(iso));

const MAX_OPEN = 8;
const MAX_SALES = 30;

interface OpenRow {
  id: string;
  product_name: string;
  channel: Channel;
  buyer_kind: BuyerKind;
  buyer_label: string | null;
  list_price_cents: number;
  message_count: number;
  updated_at: string;
}

interface SaleRow {
  id: string;
  created_at: string;
  product_name: string;
  channel: Channel;
  buyer_kind: BuyerKind;
  buyer_label: string | null;
  quantity: number;
  list_price_cents: number;
  agreed_price_cents: number;
  status: "pending" | "paid";
  paid_at: string | null;
  production_cost_cents: number | null;
  shipping_cost_cents: number | null;
  min_margin_cents: number | null;
}

function toSale(row: SaleRow): Sale {
  const hasRules =
    row.production_cost_cents !== null && row.shipping_cost_cents !== null && row.min_margin_cents !== null;
  const floorCents = hasRules
    ? computeFloorCents({
        productionCostCents: row.production_cost_cents as number,
        shippingCostCents: row.shipping_cost_cents as number,
        minMarginCents: row.min_margin_cents as number,
      })
    : null;
  return {
    dealId: row.id,
    agreedAt: row.created_at,
    productName: row.product_name,
    channel: row.channel,
    buyerKind: row.buyer_kind,
    buyerLabel: row.buyer_label,
    quantity: row.quantity,
    listPriceCents: row.list_price_cents,
    agreedPriceCents: row.agreed_price_cents,
    discountTenths: discountTenths(row.list_price_cents, row.agreed_price_cents),
    marginOverFloorCents: floorCents === null ? null : (row.agreed_price_cents - floorCents) * row.quantity,
    status: row.status,
    paidAt: row.paid_at,
  };
}

const SALE_COLUMNS = `d.id, d.created_at, p.name AS product_name, n.channel, n.buyer_kind, n.buyer_label,
       d.quantity, p.list_price_cents, d.agreed_price_cents, d.status, d.paid_at,
       r.production_cost_cents, r.shipping_cost_cents, r.min_margin_cents`;
const SALE_FROM = `FROM deals d
     JOIN negotiations n ON n.id = d.negotiation_id
     JOIN products p ON p.id = n.product_id
     LEFT JOIN pricing_rules r ON r.product_id = p.id`;

export function loadAdminActivity(db: Db = getDb(), now: string = nowIso()): AdminActivity {
  const activeSince = new Date(Date.parse(now) - ACTIVE_WINDOW_MS).toISOString();

  const openRows = db
    .prepare(
      `SELECT n.id, p.name AS product_name, n.channel, n.buyer_kind, n.buyer_label, p.list_price_cents,
              (SELECT COUNT(*) FROM messages m WHERE m.negotiation_id = n.id) AS message_count, n.updated_at
       FROM negotiations n JOIN products p ON p.id = n.product_id
       WHERE n.status = 'open' AND n.updated_at >= ?
       ORDER BY n.updated_at DESC, n.rowid DESC`,
    )
    .all(activeSince) as OpenRow[];

  const open: OpenNegotiation[] = openRows.slice(0, MAX_OPEN).map((row) => ({
    id: row.id,
    productName: row.product_name,
    channel: row.channel,
    buyerKind: row.buyer_kind,
    buyerLabel: row.buyer_label,
    listPriceCents: row.list_price_cents,
    lastPriceCents: null,
    messageCount: row.message_count,
    lastActivityAt: row.updated_at,
  }));

  const sales = (
    db.prepare(`SELECT ${SALE_COLUMNS} ${SALE_FROM} ORDER BY d.created_at DESC, d.rowid DESC LIMIT ?`).all(MAX_SALES) as SaleRow[]
  ).map(toSale);

  // Today's totals are computed over every deal of the last two days (a day in
  // the merchant's zone never starts more than 24 h before now), not over the
  // capped list above.
  const twoDaysAgo = new Date(Date.parse(now) - 2 * 86_400_000).toISOString();
  const today = dayKey(now);
  const todays = (db.prepare(`SELECT ${SALE_COLUMNS} ${SALE_FROM} WHERE d.created_at >= ?`).all(twoDaysAgo) as SaleRow[])
    .filter((row) => dayKey(row.created_at) === today);

  let paidTodayCents = 0;
  let pendingTodayCents = 0;
  let listTotalCents = 0;
  for (const row of todays) {
    const total = row.agreed_price_cents * row.quantity;
    if (row.status === "paid") paidTodayCents += total;
    else pendingTodayCents += total;
    listTotalCents += row.list_price_cents * row.quantity;
  }
  const agreedTotalCents = paidTodayCents + pendingTodayCents;

  return {
    now,
    summary: {
      inProgress: openRows.length,
      salesToday: todays.length,
      paidTodayCents,
      pendingTodayCents,
      averageVsListPercent: listTotalCents > 0 ? Math.round((agreedTotalCents * 100) / listTotalCents) : null,
    },
    open,
    sales,
  };
}
