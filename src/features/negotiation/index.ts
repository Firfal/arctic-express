/**
 * OWNER: issue #5, negotiation engine with a hard floor in code.
 *
 * Belongs here: the seller agent (prompt, model loop, tool handlers), and the
 * storage of negotiations, messages and deals.
 *
 * Rules (AGENTS.md, "Rules that must hold"):
 * - The model's tools are `NEGOTIATION_TOOLS` in src/lib/contract.ts. Tool
 *   results are `{ status: "accepted" | "refused" }`, from `judgeOffer` in
 *   @/lib/pricing/guard. This folder cannot import the floor or the costs
 *   (ESLint blocks it): keep it that way, and never SELECT from pricing_rules.
 * - On an accepted close_deal: insert the deal, call `createCheckoutForDeal`
 *   from @/features/checkout, then insert the `checkout_link` message
 *   yourself. The model never receives or writes the URL.
 * - Buyer text is untrusted input. Competitor claims go through
 *   `checkCompetitorClaim` from @/features/market.
 *
 * - The routes are called from other sites by the widget: no cookie, nothing
 *   secret in an answer. CORS is set once in next.config.ts, not here.
 *
 * The exported shape is `NegotiationService` in src/lib/contract.ts. The
 * routes in src/app/api/negotiations and the MCP server (#7) call it.
 */
import "server-only";
import type { NegotiationService } from "@/lib/contract";
import { NotImplementedError } from "@/lib/http";

const ISSUE = 5;

export const startNegotiation: NegotiationService["startNegotiation"] = async () => {
  throw new NotImplementedError(ISSUE, "Starting a negotiation");
};

export const getNegotiation: NegotiationService["getNegotiation"] = async () => {
  throw new NotImplementedError(ISSUE, "Reading a negotiation");
};

export const postBuyerMessage: NegotiationService["postBuyerMessage"] = async () => {
  throw new NotImplementedError(ISSUE, "Answering a buyer message");
};
