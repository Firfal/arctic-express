/** Public research activity stored as system text in the existing message table. */

const PREFIX = "Negotiation activity: ";

export interface ResearchSource {
  competitorName: string;
  priceCents: number;
  sourceUrl: string;
}

type KeenableEvent = { provider: "Keenable" };

export type NegotiationResearchEvent =
  | (KeenableEvent & {
      kind: "researching";
      id: string;
      query: string;
      operation: "search" | "fetch";
      competitorName: string | null;
      claimedPriceCents: number | null;
    })
  | (KeenableEvent & { kind: "research_result"; id: string; status: "found"; sources: ResearchSource[] })
  | (KeenableEvent & { kind: "research_result"; id: string; status: "not_found" | "failed"; reason: string })
  | (KeenableEvent & { kind: "market_brief"; sources: ResearchSource[] })
  | { kind: "seller_step"; step: "price_guard" };

export function isNegotiationResearch(text: string): boolean {
  return text.startsWith(PREFIX);
}

export function encodeNegotiationResearch(event: NegotiationResearchEvent): string {
  return PREFIX + JSON.stringify(event);
}

export function publicResearchText(text: string): string {
  return text.replace(/(?:https?:\/\/\S+|\b(?:[a-z0-9-]+\.)*creem\.io(?:\/\S*)?)/gi, "[link hidden]")
    .replace(/\s+/g, " ").trim().slice(0, 500);
}

export function publicResearchUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password ||
        /(^|\.)creem\.io\.?$/i.test(url.hostname)) return null;
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

function positivePrice(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function publicResearchSource(input: {
  competitorName: unknown;
  priceCents: unknown;
  sourceUrl: unknown;
}): ResearchSource | null {
  if (typeof input.sourceUrl !== "string" || !positivePrice(input.priceCents) ||
      typeof input.competitorName !== "string") return null;
  const sourceUrl = publicResearchUrl(input.sourceUrl);
  const competitorName = publicResearchText(input.competitorName).slice(0, 120);
  return sourceUrl && competitorName ? { sourceUrl, competitorName, priceCents: input.priceCents } : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function sources(value: unknown): ResearchSource[] {
  return Array.isArray(value) ? value.flatMap((source: unknown) => {
    const item = record(source);
    if (!item) return [];
    const safe = publicResearchSource({
      competitorName: item.competitorName, priceCents: item.priceCents, sourceUrl: item.sourceUrl,
    });
    return safe ? [safe] : [];
  }) : [];
}

export function parseNegotiationResearch(text: string): NegotiationResearchEvent | null {
  if (!isNegotiationResearch(text)) return null;
  let event: Record<string, unknown> | null;
  try {
    event = record(JSON.parse(text.slice(PREFIX.length)));
  } catch {
    return null;
  }
  if (!event) return null;
  if (event.kind === "seller_step" && event.step === "price_guard") return { kind: "seller_step", step: "price_guard" };
  if (event.provider !== "Keenable") return null;
  const provider = "Keenable";
  if (event.kind === "market_brief") return { kind: "market_brief", provider, sources: sources(event.sources) };

  const id = typeof event.id === "string" && /^[\w-]{1,100}$/.test(event.id) ? event.id : null;
  if (!id) return null;
  if (event.kind === "researching" && typeof event.query === "string" &&
      (event.operation === "search" || event.operation === "fetch")) {
    return {
      kind: "researching", id, provider, operation: event.operation, query: publicResearchText(event.query),
      competitorName: typeof event.competitorName === "string" ? publicResearchText(event.competitorName).slice(0, 120) : null,
      claimedPriceCents: positivePrice(event.claimedPriceCents) ? event.claimedPriceCents : null,
    };
  }
  if (event.kind === "research_result") {
    if (event.status === "found") return { kind: "research_result", id, provider, status: "found", sources: sources(event.sources) };
    if ((event.status === "not_found" || event.status === "failed") && typeof event.reason === "string") {
      return { kind: "research_result", id, provider, status: event.status, reason: publicResearchText(event.reason) };
    }
  }
  return null;
}
