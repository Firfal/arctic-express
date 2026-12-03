import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { API_ROUTES, NEGOTIATION_TOOLS } from "@/lib/contract";

/** Every string the model reads in a tool definition: descriptions at any depth. */
function descriptions(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(descriptions);
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) =>
    key === "description" && typeof child === "string" ? [child] : descriptions(child),
  );
}

describe("tools given to the model", () => {
  it("are the four tools of the contract", () => {
    expect(NEGOTIATION_TOOLS.map((t) => t.name)).toEqual([
      "propose_price",
      "offer_concession",
      "close_deal",
      "check_competitor_claim",
    ]);
  });

  it("say nothing about the floor, a minimum, a margin or a cost", () => {
    const text = descriptions(NEGOTIATION_TOOLS).join(" ");
    expect(text.length).toBeGreaterThan(100);
    expect(text).not.toMatch(/floor|minimum|lowest|margin|cost|threshold|limit/i);
  });
});

describe("API routes of the contract", () => {
  it.each(API_ROUTES.map((r) => [r.path] as const))("%s has a route file", (path) => {
    const file = fileURLToPath(new URL(`../src/app${path}/route.ts`, import.meta.url));
    expect(existsSync(file)).toBe(true);
  });
});
