/**
 * OWNER: issue #36, the live agent feed.
 *
 * Turns what the product already records (negotiations, messages, deals and
 * the MCP audit trail) into the list and the threads shown on /live. Pure: no
 * database, no file, no clock. The output carries public prices (list,
 * agreed, competitor) and checkout status.
 *
 * Only recorded facts become events. A guard refusal, an accepted
 * intermediate offer and the moment of a concession are not stored anywhere
 * today, so they are not shown.
 */
import type { BuyerKind, Cents, ConcessionKind, NegotiationChannel, NegotiationView } from "@/lib/contract";
import { isNegotiationResearch, parseNegotiationResearch, publicResearchUrl, type ResearchSource } from "@/lib/negotiation-research";

/** The shape of one MCP audit record. Mirrors `AuditEntry` in agent-access/audit.ts. */
export interface LiveAuditEntry {
  at: string;
  callId: string;
  phase: "attempt" | "completed";
  buyerId: string;
  tool: string;
  outcome: string;
  /** Written on a successful start_negotiation. Older audit lines do not have it. */
  negotiationId?: string;
}

export type LiveStatus = "open" | "awaiting_payment" | "paid" | "closed";

export type LiveEventKind =
  | "mcp_connected"
  | "mcp_call"
  | "claim_checked"
  | "research"
  | "seller_step"
  | "deal_agreed"
  | "checkout_pending"
  | "checkout_created"
  | "payment_confirmed";

export interface LiveMessage {
  type: "message";
  id: string;
  at: string;
  role: "buyer" | "seller" | "system";
  text: string;
}

export interface LiveResearch {
  status: "running" | "found" | "not_found" | "failed" | "brief";
  sources: ResearchSource[];
  lookup?: { query: string; operation: "search" | "fetch"; competitorName: string | null; claimedPriceCents: Cents | null };
  reason?: string;
}

export interface LiveEvent {
  type: "event";
  id: string;
  at: string;
  kind: LiveEventKind;
  title: string;
  detail: string | null;
  /** Tool name for an MCP call, shown in monospace. */
  code: string | null;
  link: { url: string; label: string } | null;
  /** Identical consecutive MCP calls are shown once with a count. */
  count: number;
  /** An MCP call that has started and not answered yet. */
  running: boolean;
  research?: LiveResearch;
}

export type LiveItem = LiveMessage | LiveEvent;

export interface LiveNegotiation {
  id: string;
  productName: string;
  listPriceCents: Cents;
  channel: NegotiationChannel;
  buyerKind: BuyerKind;
  buyerLabel: string | null;
  status: LiveStatus;
  createdAt: string;
  lastActivityAt: string;
  agreedPriceCents: Cents | null;
  quantity: number | null;
  items: LiveItem[];
}

export interface LiveFeedResponse {
  generatedAt: string;
  negotiations: LiveNegotiation[];
}

const STATUS: Record<NegotiationView["negotiation"]["status"], LiveStatus> = {
  open: "open",
  agreed: "awaiting_payment",
  paid: "paid",
  abandoned: "closed",
};

const CONCESSION_TEXT: Record<ConcessionKind, string> = {
  free_shipping: "free shipping",
  bundle: "a bundle",
  second_item: "a second item",
};

const TOOL_TEXT: Record<string, string> = {
  list_products: "Buyer agent listed the catalogue",
  start_negotiation: "Buyer agent started the negotiation",
  send_message: "Buyer agent sent a message",
  get_negotiation: "Buyer agent read the negotiation",
  get_checkout_link: "Buyer agent asked for the checkout link",
  get_order_status: "Buyer agent checked the order status",
  unknown: "Buyer agent called an unknown tool",
};

const OUTCOME_TEXT: Record<string, string> = {
  invalid: "Refused: invalid call",
  limited: "Refused: rate limit reached",
  unavailable: "Service unavailable",
};

/** 8900 -> "€89", 8950 -> "€89.50". Integer arithmetic only. */
export function formatEuro(cents: Cents): string {
  const euros = Math.trunc(Math.abs(cents) / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const rest = Math.abs(cents) % 100;
  return `${cents < 0 ? "-" : ""}€${euros}${rest === 0 ? "" : `.${rest.toString().padStart(2, "0")}`}`;
}

function competitorLink(url: string, checkoutUrls: ReadonlySet<string>): LiveEvent["link"] {
  try {
    const source = new URL(url);
    if (source.username || source.password || checkoutUrls.has(url) ||
        /(^|\.)creem\.io\.?$/.test(source.hostname)) return null;
    // Keep source paths visible without exposing parameters or fragments that
    // could carry a private redirect target.
    source.search = "";
    source.hash = "";
    return { url: source.href, label: source.host.replace(/^www\./, "") };
  } catch {
    return null;
  }
}

function redactUrls(text: string): string {
  return text.replace(/(?:https?:\/\/\S+|\b(?:[a-z0-9-]+\.)*creem\.io(?:\/\S*)?)/gi, "[link hidden]");
}

function event(
  id: string,
  at: string,
  kind: LiveEventKind,
  title: string,
  extra: Partial<Pick<LiveEvent, "detail" | "code" | "link" | "running" | "research">> = {},
): LiveEvent {
  return { type: "event", id, at, kind, title, detail: null, code: null, link: null, count: 1, running: false, ...extra };
}

// Written by the negotiation engine when a competitor claim was verified.
const PRICE_CHECK = /^Price check: (.+)\. Source: (https?:\/\/\S+)$/;
const PENDING_LINK = "Your payment link is being prepared. It will appear here in a moment.";

function threadItems(view: NegotiationView, checkoutUrls: ReadonlySet<string>): LiveItem[] {
  const items: LiveItem[] = [];
  const { deal } = view;
  let dealShown = false;
  let previousResearchFound = false;
  const researchById = new Map<string, LiveEvent>();
  const publicSources = (sources: ResearchSource[]) => sources.filter(({ sourceUrl }) => !checkoutUrls.has(sourceUrl));
  const pushDeal = () => {
    if (!deal || dealShown) return;
    dealShown = true;
    const units = deal.quantity === 1 ? "1 unit" : `${deal.quantity} units`;
    const extras = deal.concessions.map((kind) => CONCESSION_TEXT[kind]);
    items.push(
      event(`deal:${view.negotiation.id}`, deal.createdAt, "deal_agreed", `Offer accepted at ${formatEuro(deal.agreedPriceCents)} per unit`, {
        detail: `${units}${extras.length > 0 ? `, with ${extras.join(" and ")}` : ""}. List price ${formatEuro(view.product.listPriceCents)}.`,
      }),
    );
  };

  for (const message of view.messages) {
    // Successful checks retain a plain-text citation for older buyers.
    const followsResearch = previousResearchFound;
    previousResearchFound = false;
    // The deal is stored after the buyer's last message and before the seller's answer to it.
    if (deal && message.role !== "buyer" && message.createdAt >= deal.createdAt) pushDeal();
    if (deal && message.role === "buyer" && message.createdAt > deal.createdAt) pushDeal();

    if (message.kind === "checkout_link") {
      items.push(
        event(
          `msg:${message.id}`,
          message.createdAt,
          "checkout_created",
          deal ? `Creem checkout link created at ${formatEuro(deal.agreedPriceCents * deal.quantity)}` : "Creem checkout link created",
          { detail: "The buyer can open it in their negotiation." },
        ),
      );
    } else if (message.kind === "payment_confirmed") {
      items.push(event(`msg:${message.id}`, message.createdAt, "payment_confirmed", "Payment confirmed", { detail: redactUrls(message.text) }));
    } else if (message.role === "system") {
      if (isNegotiationResearch(message.text)) {
        const activity = parseNegotiationResearch(message.text);
        if (!activity) continue;
        switch (activity.kind) {
          case "researching": {
            const { id, query, operation, competitorName, claimedPriceCents } = activity;
            const step = event(`msg:${message.id}`, message.createdAt, "research", "Researching with Keenable", {
              running: true,
              research: { status: "running", sources: [], lookup: { query, operation, competitorName, claimedPriceCents } },
            });
            researchById.set(id, step);
            items.push(step);
            break;
          }
          case "research_result": {
            const step = researchById.get(activity.id);
            const sources = activity.status === "found" ? publicSources(activity.sources) : [];
            previousResearchFound = activity.status === "found";
            const status = previousResearchFound && sources.length === 0 ? "failed" : activity.status;
            const reason = activity.status !== "found" ? activity.reason
              : sources.length ? undefined : "No public source was available.";
            const research = { status, sources, lookup: step?.research?.lookup, reason } satisfies LiveResearch;
            const title = status === "found" ? "Keenable research" : "Could not verify this price";
            if (step) Object.assign(step, { title, running: false, research });
            else items.push(event(`msg:${message.id}`, message.createdAt, "research", title, { research }));
            break;
          }
          case "market_brief":
            items.push(event(`msg:${message.id}`, message.createdAt, "research", "Market brief used", {
              research: { status: "brief", sources: publicSources(activity.sources) },
            }));
            break;
          case "seller_step":
            items.push(event(`msg:${message.id}`, message.createdAt, "seller_step", "Seller agent is checking: price guard"));
            break;
        }
        continue;
      }

      const check = PRICE_CHECK.exec(message.text);
      if (check && followsResearch) continue;
      if (check) {
        items.push(
          event(`msg:${message.id}`, message.createdAt, "claim_checked", "Competitor claim checked with Keenable", {
            detail: `${redactUrls(check[1] ?? "")}.`,
            link: competitorLink(check[2] ?? "", checkoutUrls),
          }),
        );
      } else if (message.text === PENDING_LINK) {
        items.push(event(`msg:${message.id}`, message.createdAt, "checkout_pending", "Checkout link is being prepared"));
      } else {
        items.push({ type: "message", id: message.id, at: message.createdAt, role: "system", text: redactUrls(message.text) });
      }
    } else {
      items.push({ type: "message", id: message.id, at: message.createdAt, role: message.role, text: redactUrls(message.text) });
    }
  }
  pushDeal();
  return items;
}

interface Call {
  entry: LiveAuditEntry;
  done: boolean;
}

/**
 * Which MCP calls belong to which negotiation. A completed audit line names
 * its negotiation (`negotiationId`): the one `start_negotiation` created, or
 * the `sessionId` of a call on a negotiation the connection owns. Lines written
 * before that field existed are matched by time: starts in the order they
 * happened, other calls to the negotiation their connection started last.
 */
function auditByNegotiation(views: NegotiationView[], audit: LiveAuditEntry[]): Map<string, LiveEvent[]> {
  const result = new Map<string, LiveEvent[]>();
  if (audit.length === 0) return result;

  const calls = new Map<string, Call>();
  for (const entry of audit) {
    if (entry.phase === "completed") calls.set(entry.callId, { entry, done: true });
    else if (!calls.has(entry.callId)) calls.set(entry.callId, { entry, done: false });
  }

  const byBuyer = new Map<string, Call[]>();
  for (const call of calls.values()) {
    const list = byBuyer.get(call.entry.buyerId) ?? [];
    list.push(call);
    byBuyer.set(call.entry.buyerId, list);
  }

  const mcp = views
    .filter((view) => view.negotiation.channel === "mcp")
    .map((view) => ({ id: view.negotiation.id, createdAt: Date.parse(view.negotiation.createdAt) }))
    .sort((a, b) => a.createdAt - b.createdAt);
  const mcpIds = new Set(mcp.map((n) => n.id));

  const buyers = [...byBuyer.entries()].map(([buyerId, list]) => ({
    buyerId,
    list: list.sort((a, b) => a.entry.at.localeCompare(b.entry.at)),
  }));

  // Every successful start, from every connection, in the order they happened.
  const allStarts = [...calls.values()]
    .filter((call) => call.entry.tool === "start_negotiation" && call.done && call.entry.outcome === "ok")
    .sort((a, b) => a.entry.at.localeCompare(b.entry.at));
  const owned = new Map<string, string>(); // callId -> negotiation id
  const claimed = new Set<string>();
  // The audit line names its negotiation: nothing to guess.
  for (const call of allStarts) {
    const id = call.entry.negotiationId;
    if (id && mcpIds.has(id) && !claimed.has(id)) {
      claimed.add(id);
      owned.set(call.entry.callId, id);
    }
  }
  // Older lines: the earliest negotiation not yet claimed, created right after the call.
  for (const call of allStarts) {
    if (owned.has(call.entry.callId) || call.entry.negotiationId) continue;
    const at = Date.parse(call.entry.at);
    const match = mcp.find((n) => !claimed.has(n.id) && n.createdAt >= at - 50 && n.createdAt <= at + 5000);
    if (!match) continue;
    claimed.add(match.id);
    owned.set(call.entry.callId, match.id);
  }

  for (const { buyerId, list } of buyers) {
    // The negotiations this connection started, in order.
    const starts: { at: string; negotiationId: string }[] = [];
    for (const call of list) {
      const negotiationId = owned.get(call.entry.callId);
      if (negotiationId) starts.push({ at: call.entry.at, negotiationId });
    }
    const firstCall = list[0];
    if (!firstCall) continue;

    // Where each call goes: the negotiation its audit line names, else (older
    // lines, or a call refused before it was tied to a negotiation) the one
    // this same connection started last. Never another connection's thread.
    const placed: { call: Call; negotiationId: string }[] = [];
    for (const call of list) {
      const named = call.entry.negotiationId;
      let negotiationId = owned.get(call.entry.callId) ?? (named && mcpIds.has(named) ? named : undefined);
      if (!negotiationId && !named) {
        let owner = starts[0];
        for (const start of starts) if (start.at <= call.entry.at) owner = start;
        negotiationId = owner?.negotiationId;
      }
      if (negotiationId) placed.push({ call, negotiationId });
    }

    // The session is shown once on every negotiation this connection takes part in.
    for (const negotiationId of new Set(placed.map((p) => p.negotiationId))) {
      const events = result.get(negotiationId) ?? [];
      events.push(
        event(`mcp:${buyerId}:${negotiationId}`, firstCall.entry.at, "mcp_connected", "MCP session opened by a buyer agent", {
          detail: "First tool call on this connection.",
        }),
      );
      result.set(negotiationId, events);
    }
    for (const { call, negotiationId } of placed) {
      const failed = call.done && call.entry.outcome !== "ok";
      result.get(negotiationId)?.push(
        event(`call:${call.entry.callId}`, call.entry.at, "mcp_call", TOOL_TEXT[call.entry.tool] ?? "Buyer agent called an unknown tool", {
          code: call.entry.tool,
          detail: failed ? (OUTCOME_TEXT[call.entry.outcome] ?? "Refused") : null,
          running: !call.done,
        }),
      );
    }
  }
  return result;
}

/** Events first at equal times: a tool call is recorded before the message it carries. */
function merge(thread: LiveItem[], calls: LiveEvent[]): LiveItem[] {
  const all = [
    ...calls.map((item, index) => ({ item, rank: 0, index })),
    ...thread.map((item, index) => ({ item, rank: 1, index })),
  ];
  all.sort((a, b) => a.item.at.localeCompare(b.item.at) || a.rank - b.rank || a.index - b.index);
  const merged: LiveItem[] = [];
  for (const { item } of all) {
    const last = merged.at(-1);
    if (
      item.type === "event" &&
      item.kind === "mcp_call" &&
      last?.type === "event" &&
      last.kind === "mcp_call" &&
      last.code === item.code &&
      last.detail === item.detail &&
      !last.running &&
      !item.running
    ) {
      merged[merged.length - 1] = { ...last, count: last.count + 1 };
    } else {
      merged.push(item);
    }
  }
  return merged;
}

/** `views` newest first, `audit` oldest first. */
export function buildLiveFeed(views: NegotiationView[], audit: LiveAuditEntry[], generatedAt: string): LiveFeedResponse {
  const calls = auditByNegotiation(views, audit);
  const checkoutUrls = new Set<string>();
  for (const { deal, messages } of views) {
    for (const url of [deal?.checkoutUrl, ...messages.map((message) => message.checkoutUrl)]) {
      if (!url) continue;
      checkoutUrls.add(url);
      const publicUrl = publicResearchUrl(url);
      if (publicUrl) checkoutUrls.add(publicUrl);
    }
  }
  const negotiations = views.map((view): LiveNegotiation => {
    const { negotiation, product, deal } = view;
    const items = merge(threadItems(view, checkoutUrls), calls.get(negotiation.id) ?? []);
    const lastItemAt = items.reduce((latest, item) => (item.at > latest ? item.at : latest), negotiation.updatedAt);
    return {
      id: negotiation.id,
      productName: redactUrls(product.name),
      listPriceCents: product.listPriceCents,
      channel: negotiation.channel,
      buyerKind: negotiation.buyerKind,
      buyerLabel: negotiation.buyerLabel === null ? null : redactUrls(negotiation.buyerLabel),
      status: STATUS[negotiation.status] ?? "closed",
      createdAt: negotiation.createdAt,
      lastActivityAt: lastItemAt,
      agreedPriceCents: deal ? deal.agreedPriceCents : null,
      quantity: deal ? deal.quantity : null,
      items,
    };
  });
  return { generatedAt, negotiations };
}
