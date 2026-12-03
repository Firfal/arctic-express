/**
 * OWNER: issue #2. POST /api/onboarding
 * OnboardStoreRequest -> OnboardStoreResponse (src/lib/contract.ts).
 * Thin route: parse, call `onboardStore` from @/features/market, answer.
 */
import { notImplemented } from "@/lib/http";

export async function POST(): Promise<Response> {
  return notImplemented(2, "Store onboarding");
}
