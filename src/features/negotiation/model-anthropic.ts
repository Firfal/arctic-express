/**
 * Claude through the official Anthropic SDK (issue #5).
 * Thinking blocks are replayed unchanged within a chat turn (`raw`).
 */
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { ModelNotConfiguredError, type ModelClient, type ModelMessage, type ModelReply } from "./model";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
type Effort = (typeof EFFORTS)[number];

export interface AnthropicModelOptions {
  model: string;
  /** One of EFFORTS; anything else (for example "none") leaves the parameter out. */
  effort?: string;
  /** For tests. Defaults to `new Anthropic()`, which reads the key from the environment. */
  client?: Anthropic;
}

function toParam(message: ModelMessage): Anthropic.MessageParam {
  if (message.role === "user") return { role: "user", content: message.text };
  if (message.role === "tool") {
    return {
      role: "user",
      content: message.results.map((r) => ({ type: "tool_result", tool_use_id: r.callId, content: r.content })),
    };
  }
  const raw = message.reply.raw;
  if (Array.isArray(raw) && raw.length > 0) {
    return { role: "assistant", content: raw as Anthropic.ContentBlockParam[] };
  }
  return { role: "assistant", content: message.reply.text || "(no reply)" };
}

export function createAnthropicModelClient(options: AnthropicModelOptions): ModelClient {
  let client = options.client;
  const effort = EFFORTS.find((e) => e === options.effort) as Effort | undefined;

  return {
    async complete(request): Promise<ModelReply> {
      client ??= new Anthropic();
      try {
        const response = await client.messages.create(
          {
            model: options.model,
            max_tokens: 8000,
            system: request.system,
            tools: request.tools.map((t) => ({
              name: t.name,
              description: t.description,
              input_schema: t.input_schema,
            })),
            messages: request.messages.map(toParam),
            ...(effort ? { output_config: { effort } } : {}),
          },
          { signal: request.signal, maxRetries: 1 },
        );

        const text = response.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n");
        const toolCalls = response.content
          .filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")
          .map((b) => ({ id: b.id, name: b.name, input: b.input as unknown }));
        const stop: ModelReply["stop"] =
          response.stop_reason === "refusal"
            ? "refusal"
            : response.stop_reason === "max_tokens"
              ? "length"
              : toolCalls.length > 0
                ? "tool_use"
                : "end";
        return { text, toolCalls, stop, raw: response.content };
      } catch (error) {
        if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
          throw new ModelNotConfiguredError(
            "Anthropic rejected the credentials of the seller agent. Check ANTHROPIC_API_KEY.",
          );
        }
        if (error instanceof Anthropic.NotFoundError) {
          throw new ModelNotConfiguredError(
            `Anthropic does not know the model "${options.model}". Check NEGOTIATION_MODEL_NAME.`,
          );
        }
        throw error;
      }
    },
  };
}
