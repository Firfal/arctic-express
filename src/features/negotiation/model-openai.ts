/**
 * Any OpenAI-compatible chat-completions server with tool calling (issue #5):
 * Verda Inference, vLLM and the like. Plain fetch, no package.
 *
 * Open-weight models are sloppier with tools than Claude, so this adapter never
 * throws on a malformed answer: arguments that are not JSON come back as an
 * `invalid` tool call, which the engine refuses and carries on.
 */
import "server-only";
import type { ModelToolDefinition } from "@/lib/contract";
import {
  ModelNotConfiguredError,
  type ModelClient,
  type ModelMessage,
  type ModelReply,
  type ModelToolCall,
} from "./model";

export interface OpenAiCompatibleModelOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** For tests. Defaults to the global fetch. */
  fetchImpl?: typeof fetch;
}

export interface OpenAiTool {
  type: "function";
  function: { name: string; description: string; parameters: ModelToolDefinition["input_schema"] };
}

/** NEGOTIATION_TOOLS in the OpenAI function-calling format. */
export function toOpenAiTools(tools: readonly ModelToolDefinition[]): OpenAiTool[] {
  return tools.map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description, parameters: t.input_schema },
  }));
}

type WireMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
    }
  | { role: "tool"; tool_call_id: string; content: string };

function toWire(system: string, messages: ModelMessage[]): WireMessage[] {
  const wire: WireMessage[] = [{ role: "system", content: system }];
  for (const message of messages) {
    if (message.role === "user") {
      wire.push({ role: "user", content: message.text });
    } else if (message.role === "tool") {
      for (const r of message.results) wire.push({ role: "tool", tool_call_id: r.callId, content: r.content });
    } else if (message.reply.toolCalls.length > 0) {
      wire.push({
        role: "assistant",
        content: message.reply.text || null,
        tool_calls: message.reply.toolCalls.map((c) => ({
          id: c.id,
          type: "function",
          // Re-serialised, so that arguments the model garbled are not sent back as broken JSON.
          function: { name: c.name, arguments: JSON.stringify(c.invalid ? {} : (c.input ?? {})) },
        })),
      });
    } else {
      wire.push({ role: "assistant", content: message.reply.text || "(no reply)" });
    }
  }
  return wire;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Read one chat-completions answer. Tolerant: anything unexpected becomes text or an invalid call. */
export function parseChatCompletion(body: unknown): ModelReply {
  const choice = isRecord(body) && Array.isArray(body.choices) ? (body.choices[0] as unknown) : undefined;
  const message = isRecord(choice) && isRecord(choice.message) ? choice.message : {};
  const finish = isRecord(choice) && typeof choice.finish_reason === "string" ? choice.finish_reason : "";

  // Reasoning models served by vLLM often leave their thoughts in the content.
  const text = (typeof message.content === "string" ? message.content : "")
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, "")
    .trim();

  const toolCalls: ModelToolCall[] = [];
  const rawCalls = Array.isArray(message.tool_calls) ? (message.tool_calls as unknown[]) : [];
  rawCalls.forEach((raw, index) => {
    const fn = isRecord(raw) && isRecord(raw.function) ? raw.function : {};
    const id = isRecord(raw) && typeof raw.id === "string" && raw.id ? raw.id : `call_${index}`;
    const name = typeof fn.name === "string" ? fn.name : "";
    let input: unknown;
    let invalid = false;
    if (typeof fn.arguments === "string") {
      try {
        input = fn.arguments.trim() === "" ? {} : JSON.parse(fn.arguments);
      } catch {
        invalid = true;
      }
    } else if (isRecord(fn.arguments)) {
      input = fn.arguments;
    } else {
      invalid = true;
    }
    toolCalls.push(invalid ? { id, name, input: undefined, invalid: true } : { id, name, input });
  });

  const stop: ModelReply["stop"] =
    toolCalls.length > 0
      ? "tool_use"
      : finish === "length"
        ? "length"
        : finish === "content_filter"
          ? "refusal"
          : "end";
  return { text, toolCalls, stop };
}

export function createOpenAiCompatibleModelClient(options: OpenAiCompatibleModelOptions): ModelClient {
  const url = `${options.baseUrl.replace(/\/+$/, "")}/chat/completions`;

  return {
    async complete(request): Promise<ModelReply> {
      const doFetch = options.fetchImpl ?? fetch;
      const response = await doFetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${options.apiKey}` },
        body: JSON.stringify({
          model: options.model,
          messages: toWire(request.system, request.messages),
          tools: toOpenAiTools(request.tools),
          tool_choice: "auto",
          max_tokens: 1024,
          temperature: 0.3,
        }),
        signal: request.signal,
      });

      if (response.status === 401 || response.status === 403) {
        throw new ModelNotConfiguredError(
          "The model server rejected the credentials of the seller agent. Check NEGOTIATION_MODEL_API_KEY.",
        );
      }
      if (response.status === 404) {
        throw new ModelNotConfiguredError(
          `The model server does not know "${options.model}" at this address. Check NEGOTIATION_MODEL_NAME and NEGOTIATION_MODEL_BASE_URL.`,
        );
      }
      if (!response.ok) throw new Error(`Model server answered HTTP ${response.status}`);

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      return parseChatCompletion(body);
    },
  };
}
