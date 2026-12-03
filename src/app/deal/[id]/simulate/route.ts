import { POST as receiveCreemWebhook } from "@/app/api/creem/webhook/route";
import { CheckoutError } from "@/features/checkout";
import { createSimulationRequest } from "@/features/deal-simulation";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  try {
    const simulation = createSimulationRequest(id);
    if (!simulation) return jsonError(404, "not_found", "Simulated deal not found.");
    return await receiveCreemWebhook(simulation);
  } catch (error) {
    if (error instanceof CheckoutError) return jsonError(error.status, error.code, error.message);
    return jsonError(500, "internal", "Unable to process the payment simulation.");
  }
}
