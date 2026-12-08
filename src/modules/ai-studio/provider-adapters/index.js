import { anthropicAdapter } from "./anthropic.js";
import { geminiAdapter } from "./gemini.js";
import { createOpenAICompatibleAdapter } from "./openai-compatible.js";
import {
  ProviderAdapterError,
  requestProvider,
  streamProvider,
} from "./shared.js";

const openaiAdapter = createOpenAICompatibleAdapter({
  id: "openai",
  defaultBaseURL: "https://api.openai.com/v1",
  defaultModel: "gpt-4.1-mini",
  keyEnv: "OPENAI_API_KEY",
  baseUrlEnv: "OPENAI_BASE_URL",
  modelEnv: "OPENAI_MODEL",
});

const openRouterAdapter = createOpenAICompatibleAdapter({
  id: "openrouter",
  defaultBaseURL: "https://openrouter.ai/api",
  defaultModel: "nvidia/nemotron-3-ultra-550b-a55b",
  keyEnv: "OPENROUTER_API_KEY",
  baseUrlEnv: "OPENROUTER_BASE_URL",
  modelEnv: "OPENROUTER_MODEL",
  fallbackKeyEnv: "ANTHROPIC_API_KEY",
  fallbackBaseUrlEnv: "ANTHROPIC_BASE_URL",
  fallbackModelEnv: "ANTHROPIC_MODEL",
});

const adapters = new Map();

export function registerProviderAdapter(adapter) {
  if (!adapter?.id || typeof adapter.resolveConfig !== "function") {
    throw new TypeError("Provider adapter requires an id and resolveConfig().");
  }
  if (adapters.has(adapter.id)) {
    throw new Error(`Provider adapter "${adapter.id}" is already registered.`);
  }
  adapters.set(adapter.id, adapter);
}

for (const adapter of [
  anthropicAdapter,
  openaiAdapter,
  geminiAdapter,
  openRouterAdapter,
]) {
  registerProviderAdapter(adapter);
}

export function resolveProviderAdapter(env = process.env) {
  const id = env.AI_PROVIDER?.trim().toLowerCase() || "openrouter";
  const adapter = adapters.get(id);
  if (!adapter) {
    throw new ProviderAdapterError(
      "configuration",
      "AI provider is not supported.",
    );
  }
  return { adapter, config: adapter.resolveConfig(env) };
}

export function generateWithProvider(adapter, config, input, options = {}) {
  return requestProvider(adapter, config, input, options);
}

export function streamWithProvider(adapter, config, input, options = {}) {
  return streamProvider(adapter, config, input, options);
}

export { ProviderAdapterError };
