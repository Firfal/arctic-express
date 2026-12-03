import "server-only";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { BuyerToolName } from "./tools";
export interface AuditEntry {
  at: string;
  callId: string;
  phase: "attempt" | "completed";
  buyerId: string;
  tool: BuyerToolName | "unknown";
  outcome: "ok" | "invalid" | "limited" | "unavailable";
}
// Metadata only: no arguments, buyer text, prompts, URLs or raw errors.
export function writeAudit(entry: AuditEntry): void {
  const path = resolve(process.env.MCP_AUDIT_PATH || "data/mcp-audit.jsonl");
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
}
