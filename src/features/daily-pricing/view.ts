/**
 * OWNER: issue #3. Shapes of the merchant's report page. Types only.
 * MERCHANT ONLY: `floorCents` is here. Never import this from buyer-facing code.
 */
import type { Cents, DealStatus, IsoDateTime, PriceSource, PricingRunStatus } from "@/lib/contract";

/** A competitor price as stored with a decision: the contract's PriceSource plus the offer title. */
export interface StoredSource extends PriceSource {
  title?: string;
}

export interface RunSummary {
  runId: string;
  status: PricingRunStatus;
  startedAt: IsoDateTime;
  finishedAt: IsoDateTime | null;
  productsChecked: number;
  pricesChanged: number;
  floorHeld: number;
  withoutMarketData: number;
}

/** What the run decided for one product, changed or not. */
export interface ProductDecision {
  productId: string;
  productName: string;
  oldPriceCents: Cents;
  newPriceCents: Cents;
  reason: string;
  sources: StoredSource[];
  marketMedianCents: Cents | null;
  floorHeld: boolean;
  /** The floor today, from the merchant's rules. Null when no rules are set. */
  floorCents: Cents | null;
}

export interface AcceptedDeal {
  dealId: string;
  agreedPriceCents: Cents;
  quantity: number;
  status: DealStatus;
  createdAt: IsoDateTime;
}

export interface ProductDeals {
  productId: string;
  productName: string;
  listPriceCents: Cents;
  deals: AcceptedDeal[];
  medianAgreedCents: Cents | null;
  /** A sentence when the deals support one, otherwise null. */
  recommendation: string | null;
}

export interface ReportView {
  /** The pricing rule in one sentence. */
  rule: string;
  latest: (RunSummary & { decisions: ProductDecision[] }) | null;
  /** Every run, newest first, the latest included. */
  history: RunSummary[];
  deals: ProductDeals[];
}
