import "server-only";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { BuyerToolName } from "./tools";
export interface AuditEntry {
  at: string;
  callId: string;
  phase: "attempt" | "completed";
  buyerId: string;
  tool: BuyerToolName | "unknown";
  outcome: "ok" | "invalid" | "limited" | "unavailable";
  /** The negotiation a call is about, once known: the one start_negotiation created, or the sessionId of a call on a negotiation this connection owns (#36). */
  negotiationId?: string;
}
// Metadata only: no arguments, buyer text, prompts, URLs or raw errors.
export function writeAudit(entry: AuditEntry): void {
  const path = resolve(process.env.MCP_AUDIT_PATH || "data/mcp-audit.jsonl");
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
}

/**
 * Read-only: the last audit records, oldest first, for the live feed (#36).
 * A missing file or a damaged line gives fewer records, never an error.
 */
export function readAudit(limit = 2000): AuditEntry[] {
  let text: string;
  try {
    text = readFileSync(resolve(process.env.MCP_AUDIT_PATH || "data/mcp-audit.jsonl"), "utf8");
  } catch {
    return [];
  }
  const entries: AuditEntry[] = [];
  for (const line of text.split("\n").slice(-limit - 1)) {
    if (!line) continue;
    try {
      const value = JSON.parse(line) as Partial<AuditEntry> | null;
      if (
        value &&
        typeof value.at === "string" &&
        typeof value.callId === "string" &&
        typeof value.buyerId === "string" &&
        typeof value.tool === "string" &&
        (value.phase === "attempt" || value.phase === "completed") &&
        typeof value.outcome === "string" &&
        (value.negotiationId === undefined || typeof value.negotiationId === "string")
      ) {
        entries.push(value as AuditEntry);
      }
    } catch {
      // A half-written line: skip it.
    }
  }
  return entries;
}
