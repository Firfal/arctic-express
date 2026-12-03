/**
 * OWNER: issue #37. Shape of GET /api/admin/activity and the pure helpers the
 * admin page shares with the server. MERCHANT ONLY: a sale row carries the
 * margin over the floor. No `server-only` here: the client component imports it.
 */
import type { BuyerKind, NegotiationChannel as Channel } from "@/lib/contract";

export interface ActivitySummary {
  /** Open negotiations with activity inside the window (see ACTIVE_WINDOW_MS). */
  inProgress: number;
  /** Deals agreed today (merchant's time zone), paid or not. */
  salesToday: number;
  /** Unit price x quantity of today's deals that are paid. */
  paidTodayCents: number;
  /** Unit price x quantity of today's deals still waiting for payment. */
  pendingTodayCents: number;
  /** Today's agreed total as a share of the list total, whole percent. Null without a sale. */
  averageVsListPercent: number | null;
}

export interface OpenNegotiation {
  id: string;
  productName: string;
  channel: Channel;
  buyerKind: BuyerKind;
  buyerLabel: string | null;
  listPriceCents: number;
  /**
   * Last price on the table. The database does not store offers (they live in
   * the negotiation engine's memory), so this is null until a read function exists.
   */
  lastPriceCents: number | null;
  messageCount: number;
  lastActivityAt: string;
}

export interface Sale {
  dealId: string;
  agreedAt: string;
  productName: string;
  channel: Channel;
  buyerKind: BuyerKind;
  buyerLabel: string | null;
  quantity: number;
  /** Current list price, per unit. The list price at the time of the deal is not stored. */
  listPriceCents: number;
  /** Per unit. */
  agreedPriceCents: number;
  /** (list - agreed) / list, in tenths of a percent. Negative when sold above the current list price. */
  discountTenths: number;
  /** (agreed - floor) x quantity. Null when the product has no rules any more. */
  marginOverFloorCents: number | null;
  status: "pending" | "paid";
  paidAt: string | null;
}

export interface AdminActivity {
  /** Server clock when this was read: relative times are computed against it. */
  now: string;
  summary: ActivitySummary;
  open: OpenNegotiation[];
  sales: Sale[];
}

/** An open negotiation silent for longer than this is no longer "in progress". */
export const ACTIVE_WINDOW_MS = 30 * 60_000;

export const CHANNEL_LABEL: Record<Channel, string> = { widget: "Widget", mcp: "MCP", webmcp: "WebMCP" };

/** (list - agreed) / list in tenths of a percent, rounded. 8900 -> 7900 gives 112 (11.2%). */
export function discountTenths(listPriceCents: number, agreedPriceCents: number): number {
  if (listPriceCents <= 0) return 0;
  return Math.round(((listPriceCents - agreedPriceCents) * 1000) / listPriceCents);
}

/** 112 -> "−11.2%", 0 -> "0%", -50 -> "+5%". */
export function formatDiscount(tenths: number): string {
  if (tenths === 0) return "0%";
  const abs = Math.abs(tenths);
  const rest = abs % 10;
  return `${tenths > 0 ? "−" : "+"}${(abs - rest) / 10}${rest ? `.${rest}` : ""}%`;
}

/** "just now", "42 s ago", "5 min ago", "3 h ago". */
export function formatAgo(iso: string, nowIso: string): string {
  const seconds = Math.max(0, Math.floor((Date.parse(nowIso) - Date.parse(iso)) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  return `${Math.floor(seconds / 3600)} h ago`;
}
