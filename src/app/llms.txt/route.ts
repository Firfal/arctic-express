import { negotiationGuide } from "@/lib/agent-discovery";

export function GET(): Response {
  return new Response(negotiationGuide(), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
