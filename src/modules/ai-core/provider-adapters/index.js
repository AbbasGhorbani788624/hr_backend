import { createOpenAICompatibleAdapter } from "./openai-compatible.js";
import {
  ProviderAdapterError,
  requestProvider,
  streamProvider,
} from "./shared.js";

const chatProviderAdapter = createOpenAICompatibleAdapter({
  id: "anthropic",
  defaultBaseURL: "https://api.gapgpt.ir/v1",
  defaultModel: "qwen3.8-flash",
  keyEnv: "ANTHROPIC_API_KEY",
  baseUrlEnv: "ANTHROPIC_BASE_URL",
  modelEnv: "ANTHROPIC_MODEL",
});

export function resolveProviderAdapter(env = process.env) {
  return {
    adapter: chatProviderAdapter,
    config: chatProviderAdapter.resolveConfig(env),
  };
}

export function generateWithProvider(adapter, config, input, options = {}) {
  return requestProvider(adapter, config, input, options);
}

export function streamWithProvider(adapter, config, input, options = {}) {
  return streamProvider(adapter, config, input, options);
}

export { ProviderAdapterError };