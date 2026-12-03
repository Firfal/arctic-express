import "server-only";
import type { DealStatus } from "@/lib/contract";
import { getDb, type Db } from "@/lib/db";

interface ReceiptRow {
  id: string;
  storeName: string;
  productName: string;
  quantity: number;
  listUnitPriceCents: number;
  agreedUnitPriceCents: number;
  status: DealStatus;
  paidAt: string | null;
}

export function readDealReceipt(id: string, db: Db = getDb()) {
  const receipt = db.prepare(`
    SELECT d.id, s.name AS storeName, p.name AS productName, d.quantity,
           p.list_price_cents AS listUnitPriceCents, d.agreed_price_cents AS agreedUnitPriceCents,
           d.status, d.paid_at AS paidAt
      FROM deals d
      JOIN negotiations n ON n.id = d.negotiation_id
      JOIN products p ON p.id = n.product_id
      JOIN stores s ON s.id = p.store_id
     WHERE d.id = ?
  `).get(id) as ReceiptRow | undefined;
  if (!receipt) return undefined;

  const listTotalCents = receipt.listUnitPriceCents * receipt.quantity;
  const agreedTotalCents = receipt.agreedUnitPriceCents * receipt.quantity;
  const savingsCents = Math.max(0, listTotalCents - agreedTotalCents);

  return {
    ...receipt,
    listTotalCents,
    agreedTotalCents,
    savingsCents,
    savingsPercent: savingsCents / listTotalCents,
  };
}
