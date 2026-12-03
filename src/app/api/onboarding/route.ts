import { z } from "zod";
import { MarketInputError, onboardStore } from "@/features/market";
import { jsonError } from "@/lib/http";

const input = z.object({ storeUrl: z.string().trim().min(1).max(2048) });

export async function POST(request: Request): Promise<Response> {
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "bad_request", "Enter a store URL.");
  try {
    return Response.json(await onboardStore(parsed.data));
  } catch (error) {
    if (error instanceof MarketInputError) return jsonError(422, "bad_request", error.message);
    return jsonError(500, "internal", "Could not onboard this store.");
  }
}
