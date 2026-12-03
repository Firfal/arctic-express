/**
 * Chooses the model of the seller agent from the environment (issue #5).
 */
import "server-only";
import { ModelNotConfiguredError, type ModelClient } from "./model";
import { createAnthropicModelClient } from "./model-anthropic";
import { createOpenAiCompatibleModelClient } from "./model-openai";

export const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5";
export const DEFAULT_OPENAI_COMPATIBLE_BASE_URL = "https://inference.verda.com/v1";
export const DEFAULT_OPENAI_COMPATIBLE_MODEL = "kimi-k3-1-pro";

type Env = Record<string, string | undefined>;

/**
 * Build the model client from the environment. Throws `ModelNotConfiguredError`
 * with a message that says which variable is missing; never reads a key into a file.
 *
 *   NEGOTIATION_MODEL_PROVIDER  anthropic (default) | openai-compatible
 *   NEGOTIATION_MODEL_NAME      model id (default depends on the provider)
 *   NEGOTIATION_MODEL_EFFORT    anthropic only: low (default) | medium | high | xhigh | max | none
 *   ANTHROPIC_API_KEY           anthropic
 *   NEGOTIATION_MODEL_BASE_URL  openai-compatible (default: Verda Inference)
 *   NEGOTIATION_MODEL_API_KEY   openai-compatible
 */
export function createModelClientFromEnv(env: Env = process.env): ModelClient {
  const provider = (env.NEGOTIATION_MODEL_PROVIDER || "anthropic").trim().toLowerCase();
  const name = env.NEGOTIATION_MODEL_NAME?.trim();

  if (provider === "anthropic") {
    if (!env.ANTHROPIC_API_KEY && !env.ANTHROPIC_AUTH_TOKEN) {
      throw new ModelNotConfiguredError(
        "The seller agent has no model: ANTHROPIC_API_KEY is not set. Add it to .env and restart, or set NEGOTIATION_MODEL_PROVIDER=openai-compatible.",
      );
    }
    return createAnthropicModelClient({
      model: name || DEFAULT_ANTHROPIC_MODEL,
      effort: (env.NEGOTIATION_MODEL_EFFORT || "low").trim().toLowerCase(),
    });
  }

  if (provider === "openai-compatible") {
    const apiKey = env.NEGOTIATION_MODEL_API_KEY;
    if (!apiKey) {
      throw new ModelNotConfiguredError(
        "The seller agent has no model: NEGOTIATION_MODEL_API_KEY is not set (NEGOTIATION_MODEL_PROVIDER=openai-compatible). Add it to .env and restart.",
      );
    }
    return createOpenAiCompatibleModelClient({
      baseUrl: env.NEGOTIATION_MODEL_BASE_URL?.trim() || DEFAULT_OPENAI_COMPATIBLE_BASE_URL,
      apiKey,
      model: name || DEFAULT_OPENAI_COMPATIBLE_MODEL,
    });
  }

  throw new ModelNotConfiguredError(
    `Unknown NEGOTIATION_MODEL_PROVIDER "${provider}". Use "anthropic" or "openai-compatible".`,
  );
}
