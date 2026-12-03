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
 * - Widget routes use a separate negotiation token and do not use cookies.
 *   CORS is set once in next.config.ts.
 *
 * The exported shape is `NegotiationService` in src/lib/contract.ts. The
 * routes in src/app/api/negotiations and the MCP server (#7) call it.
 */
import "server-only";
import type { NegotiationService } from "@/lib/contract";
import { createCheckoutForDeal } from "@/features/checkout";
import { checkCompetitorClaim, getCachedMarketBrief } from "@/features/market";
import { createNegotiationEngine } from "./engine";
import type { ModelClient } from "./model";
import { createModelClientFromEnv } from "./model-env";
import type { NegotiationState, ProductGuard } from "./policy";

export { createNegotiationEngine, NegotiationError, type EngineOptions } from "./engine";
export { ModelNotConfiguredError, type ModelClient, type ModelReply, type ModelRequest } from "./model";
export { createModelClientFromEnv } from "./model-env";
export { errorResponse, readJsonBody } from "./http";
export { authenticateWidget, issueWidgetToken, rateLimitWidget } from "./widget-access";

// Kept across hot reloads in `next dev`, like the database connection, so that a
// reload in the middle of a chat does not forget what was already checked.
const globalForEngine = globalThis as unknown as {
  __arcticNegotiationStates?: Map<string, NegotiationState>;
  __arcticProductGuards?: Map<string, ProductGuard>;
  __arcticNegotiationModel?: ModelClient;
};

let engine: NegotiationService | undefined;

function defaultEngine(): NegotiationService {
  engine ??= createNegotiationEngine({
    getModel: () => (globalForEngine.__arcticNegotiationModel ??= createModelClientFromEnv()),
    checkout: { createCheckoutForDeal: (dealId) => createCheckoutForDeal(dealId) },
    market: {
      checkCompetitorClaim: (productId, input, reportFailure) => checkCompetitorClaim(productId, input, reportFailure),
      getCachedMarketBrief: (productId) => getCachedMarketBrief(productId),
    },
    states: (globalForEngine.__arcticNegotiationStates ??= new Map()),
    productGuards: (globalForEngine.__arcticProductGuards ??= new Map()),
  });
  return engine;
}

export const startNegotiation: NegotiationService["startNegotiation"] = (input) =>
  defaultEngine().startNegotiation(input);

export const getNegotiation: NegotiationService["getNegotiation"] = (negotiationId) =>
  defaultEngine().getNegotiation(negotiationId);

export const postBuyerMessage: NegotiationService["postBuyerMessage"] = (negotiationId, input) =>
  defaultEngine().postBuyerMessage(negotiationId, input);
