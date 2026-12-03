/**
 * Storage of negotiations, messages and deals (issue #5). Existing tables only.
 * Never reads `pricing_rules`.
 */
import "server-only";
import type {
  ConcessionKind,
  Deal,
  Message,
  MessageKind,
  MessageRole,
  Negotiation,
  NegotiationView,
  StartNegotiationRequest,
} from "@/lib/contract";
import { CONCESSION_KINDS } from "@/lib/contract";
import { isCreemCheckoutUrl } from "@/lib/creem-checkout-url";
import { newId, nowIso, type Db } from "@/lib/db";
import { getProduct } from "@/lib/db/products";

interface NegotiationRow {
  id: string;
  product_id: string;
  buyer_kind: Negotiation["buyerKind"];
  channel: Negotiation["channel"];
  buyer_label: string | null;
  status: Negotiation["status"];
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  negotiation_id: string;
  role: MessageRole;
  kind: MessageKind;
  text: string;
  checkout_url: string | null;
  created_at: string;
}

interface DealRow {
  id: string;
  negotiation_id: string;
  quantity: number;
  agreed_price_cents: number;
  currency: "EUR";
  concessions: string;
  status: Deal["status"];
  checkout_url: string | null;
  created_at: string;
  paid_at: string | null;
}

function toNegotiation(row: NegotiationRow): Negotiation {
  return {
    id: row.id,
    productId: row.product_id,
    buyerKind: row.buyer_kind,
    channel: row.channel,
    buyerLabel: row.buyer_label,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    negotiationId: row.negotiation_id,
    role: row.role,
    kind: row.kind,
    text: row.text,
    checkoutUrl: isCreemCheckoutUrl(row.checkout_url) ? row.checkout_url : null,
    createdAt: row.created_at,
  };
}

function parseConcessions(json: string): ConcessionKind[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? CONCESSION_KINDS.filter((k) => parsed.includes(k)) : [];
  } catch {
    return [];
  }
}

export function insertNegotiation(db: Db, input: StartNegotiationRequest): string {
  const id = newId("neg");
  const now = nowIso();
  db.prepare(
    `INSERT INTO negotiations (id, product_id, buyer_kind, channel, buyer_label, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, input.productId, input.buyerKind, input.channel, input.buyerLabel ?? null, now, now);
  return id;
}

export function getNegotiationRow(db: Db, negotiationId: string): Negotiation | null {
  const row = db.prepare("SELECT * FROM negotiations WHERE id = ?").get(negotiationId) as
    | NegotiationRow
    | undefined;
  return row ? toNegotiation(row) : null;
}

export function listMessages(db: Db, negotiationId: string): Message[] {
  const rows = db
    .prepare(
      `SELECT id, negotiation_id, role, kind, text, checkout_url, created_at
       FROM messages WHERE negotiation_id = ? ORDER BY created_at, rowid`,
    )
    .all(negotiationId) as MessageRow[];
  return rows.map(toMessage);
}

export function insertMessage(
  db: Db,
  negotiationId: string,
  message: { role: MessageRole; kind?: MessageKind; text: string; checkoutUrl?: string; clientMessageId?: string },
): string {
  const now = nowIso();
  const id = newId("msg");
  db.transaction(() => {
    db.prepare(
      `INSERT INTO messages (id, negotiation_id, role, kind, text, checkout_url, client_message_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      negotiationId,
      message.role,
      message.kind ?? "text",
      message.text,
      message.checkoutUrl ?? null,
      message.clientMessageId ?? null,
      now,
    );
    db.prepare("UPDATE negotiations SET updated_at = ? WHERE id = ?").run(now, negotiationId);
  })();
  return id;
}

export function getClientMessageId(db: Db, negotiationId: string, clientMessageId: string): string | undefined {
  const row = db
    .prepare("SELECT id FROM messages WHERE negotiation_id = ? AND client_message_id = ? AND role = 'buyer'")
    .get(negotiationId, clientMessageId) as { id: string } | undefined;
  return row?.id;
}

export function getDeal(db: Db, negotiationId: string, productId: string): Deal | null {
  const row = db
    .prepare(
      `SELECT id, negotiation_id, quantity, agreed_price_cents, currency, concessions, status,
              checkout_url, created_at, paid_at
       FROM deals WHERE negotiation_id = ?`,
    )
    .get(negotiationId) as DealRow | undefined;
  if (!row) return null;
  return {
    id: row.id,
    negotiationId: row.negotiation_id,
    productId,
    quantity: row.quantity,
    agreedPriceCents: row.agreed_price_cents,
    currency: row.currency,
    concessions: parseConcessions(row.concessions),
    status: row.status,
    checkoutUrl: isCreemCheckoutUrl(row.checkout_url) ? row.checkout_url : null,
    createdAt: row.created_at,
    paidAt: row.paid_at,
  };
}

/**
 * Record the agreement and mark the negotiation agreed, together. The database
 * refuses a price under the limit and a second deal: both surface as `false`.
 */
export function insertDeal(
  db: Db,
  negotiationId: string,
  deal: { unitPriceCents: number; quantity: number; concessions: ConcessionKind[] },
  buyerMessageId?: string,
): boolean {
  const now = nowIso();
  try {
    db.transaction(() => {
      const updated = db
        .prepare(`UPDATE negotiations SET status = 'agreed', updated_at = ?
          WHERE id = ? AND status = 'open'
            AND (? IS NULL OR ? = (
              SELECT id FROM messages WHERE negotiation_id = negotiations.id AND role = 'buyer'
              ORDER BY rowid DESC LIMIT 1
            ))`)
        .run(now, negotiationId, buyerMessageId ?? null, buyerMessageId ?? null);
      if (updated.changes !== 1) throw new Error("negotiation is not open");
      db.prepare(
        `INSERT INTO deals (id, negotiation_id, quantity, agreed_price_cents, concessions, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(newId("deal"), negotiationId, deal.quantity, deal.unitPriceCents, JSON.stringify(deal.concessions), now);
    })();
    return true;
  } catch {
    return false;
  }
}

export function loadView(db: Db, negotiationId: string): NegotiationView | null {
  const negotiation = getNegotiationRow(db, negotiationId);
  if (!negotiation) return null;
  const product = getProduct(negotiation.productId, db);
  if (!product) return null;
  return {
    negotiation,
    product,
    messages: listMessages(db, negotiationId),
    deal: getDeal(db, negotiationId, negotiation.productId),
  };
}

/**
 * Read-only listing for the live feed (#36): the most recently started
 * negotiations with their messages and deal, newest first.
 */
export function listRecentViews(db: Db, limit = 30): NegotiationView[] {
  const rows = db
    .prepare("SELECT id FROM negotiations ORDER BY created_at DESC, rowid DESC LIMIT ?")
    .all(Math.max(1, Math.min(limit, 100))) as { id: string }[];
  return rows.map((row) => loadView(db, row.id)).filter((view): view is NegotiationView => view !== null);
}
