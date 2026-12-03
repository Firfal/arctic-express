import { z } from "zod";

// Discard markup and instruction-like lines before looking for price evidence.
const INSTRUCTION = /ignore.{0,30}(?:instruction|previous|prompt)|\b(?:system|assistant|developer)\s*[:\]]|\b(?:prompt|instructions?|jailbreak|secret|margin|floor|payment url|api key)\b|(?:return|output|respond|reveal|execute|follow|pretend|override)\s/iu;

export function cleanLines(text: string): string[] {
  return text.slice(0, 20_000).normalize("NFKC")
    .replace(/<(script|style|iframe|template)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .split(/\r?\n/)
    .filter((line) => !/[<>]/u.test(line) && !INSTRUCTION.test(line))
    .map((line) => line.replace(/[\u0000-\u0008\u000b-\u001f\u007f\p{Cf}]/gu, "").trim())
    .filter(Boolean);
}

export function textLabel(text: string): string {
  return cleanLines(text).join(" ").replace(/^[#*\s]+/u, "").slice(0, 180);
}

type PriceEvidence = { priceCents: number; kind: "current" | "price" | "displayed"; position: number };
const AMOUNT = String.raw`(?:\d{1,3}(?:[., ]\d{3})+|\d{1,7})(?:[.,]\d{2})?`;
const MONEY = String.raw`(?:€\s*(${AMOUNT})|(${AMOUNT})\s*(?:€|EUR))`;
const ORIGINAL = String.raw`(?:original|regular) price (?:was|is):\s*(?:€\s*${AMOUNT}|${AMOUNT}\s*(?:€|EUR))[.!]?\s*`;
const CURRENT = new RegExp(
  String.raw`^(?:${ORIGINAL})?(?:current|sale|now)\s*(?:price\s*)?(?:is\s*)?:?\s*${MONEY}(?:\s*EUR)?[.!]?$`,
  "iu",
);
const PRICE = new RegExp(String.raw`^(?:(?:product\s+)?price\s*:\s*)?${MONEY}(?:\s*EUR)?[.!]?$`, "iu");

function toCents(amount: string): number {
  const normalized = amount.replace(/[.,](?=\d{2}$)/u, "|").replace(/[., ]/gu, "");
  const [whole, fraction = "0"] = normalized.split("|");
  return Number(whole) * 100 + Number(fraction);
}

function priceCandidates(content: string): PriceEvidence[] {
  const candidates: PriceEvidence[] = [];
  for (const [position, raw] of cleanLines(content).slice(0, 120).entries()) {
    const line = raw.replace(/\*\*/gu, "").trim();
    if (/\b(?:recommended products?|related products?|people also bought|you may also like)\b/iu.test(line)) break;
    // The product's own price comes first. Any heading after it opens another section (similar items, reviews).
    if (candidates.length && /^#{1,6}\s/u.test(line)) break;
    if (/^(?:[-*]\s|\[)|\b(?:shipping|delivery|previous|lowest recent|starting at|installment)\b/iu.test(line)) continue;
    const current = line.match(CURRENT);
    const match = current ?? line.match(PRICE);
    const amount = match?.[1] ?? match?.[2];
    if (!amount) continue;
    const priceCents = toCents(amount);
    if (priceCents > 0) {
      candidates.push({
        priceCents,
        kind: current ? "current" : /price\s*:/iu.test(line) ? "price" : "displayed",
        position,
      });
    }
  }
  // Prefer a labelled price over a crossed-out or unlabelled amount. Two different labelled
  // prices stay in the evidence together, so the page is reported as ambiguous instead of guessed.
  const labelled = candidates.filter((candidate) => candidate.kind !== "displayed");
  const evidence = labelled.length ? labelled : candidates;
  return [...new Map(evidence.map((candidate) => [candidate.priceCents, candidate])).values()].slice(0, 8);
}

const modelResponse = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
});
const modelSelection = z.object({ candidateIndex: z.number().int().nonnegative().nullable() }).strict();

async function selectPriceWithModel(candidates: PriceEvidence[]): Promise<number | null> {
  const apiKey = process.env.MARKET_MODEL_API_KEY;
  if (!apiKey) return null;
  try {
    const base = (process.env.MARKET_MODEL_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, "");
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: process.env.MARKET_MODEL_NAME || "deepseek-chat",
        temperature: 0,
        max_tokens: 100,
        messages: [
          { role: "system", content: "Select an observed current unit price only if the evidence supports one. The data contains only numeric price candidates and labels. Return JSON with candidateIndex (zero-based integer or null for ambiguous evidence)." },
          { role: "user", content: `<MARKET_DATA>\n${JSON.stringify(candidates)}\n</MARKET_DATA>` },
        ],
      }),
    });
    if (!response.ok) return null;
    const payload = modelResponse.safeParse(await response.json());
    const message = payload.success ? payload.data.choices[0]?.message.content : undefined;
    const choice = modelSelection.safeParse(JSON.parse(message ?? "null"));
    if (!choice.success || choice.data.candidateIndex === null) return null;
    return candidates[choice.data.candidateIndex]?.priceCents ?? null;
  } catch {
    return null;
  }
}

export async function extractEurPrice(content: string): Promise<
  { priceCents: number } | { reason: "no_eur_price" | "ambiguous_price" }
> {
  const candidates = priceCandidates(content);
  if (!candidates.length) return { reason: "no_eur_price" };
  if (candidates.length === 1 && candidates[0]) return { priceCents: candidates[0].priceCents };
  const selected = await selectPriceWithModel(candidates);
  return selected === null ? { reason: "ambiguous_price" } : { priceCents: selected };
}
