/**
 * The model behind the seller agent, as the engine sees it (issue #5).
 *
 * The engine talks to `ModelClient` only, in a provider-neutral shape, so that
 * it runs the same on Claude, on an OpenAI-compatible server (Verda, vLLM) and
 * on the scripted fake used by the tests. Nothing in here knows a price rule.
 */
import "server-only";
import type { ModelToolDefinition } from "@/lib/contract";

export interface ModelToolCall {
  id: string;
  name: string;
  /** Parsed arguments. Untrusted: the engine validates every field. */
  input: unknown;
  /** Set when the provider returned arguments that are not valid JSON. */
  invalid?: boolean;
}

export interface ModelReply {
  text: string;
  toolCalls: ModelToolCall[];
  stop: "end" | "tool_use" | "refusal" | "length";
  /** Provider-specific content, replayed unchanged within the same turn (thinking blocks). */
  raw?: unknown;
}

export interface ModelToolResult {
  callId: string;
  name: string;
  /** JSON text. */
  content: string;
}

export type ModelMessage =
  | { role: "user"; text: string }
  | { role: "assistant"; reply: ModelReply }
  | { role: "tool"; results: ModelToolResult[] };

export interface ModelRequest {
  system: string;
  messages: ModelMessage[];
  tools: readonly ModelToolDefinition[];
  /** Aborts when the chat turn runs out of time. */
  signal: AbortSignal;
}

export interface ModelClient {
  complete(request: ModelRequest): Promise<ModelReply>;
}

/** The model cannot be reached because of configuration (missing or rejected key). */
export class ModelNotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelNotConfiguredError";
  }
}
