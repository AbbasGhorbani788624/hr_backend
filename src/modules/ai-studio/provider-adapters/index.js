/**
 * Re-exports ai-core provider adapters for AI Studio routes.
 * Prefer importing from `ai-core/provider-adapters` in domain modules.
 */
export {
  ProviderAdapterError,
  generateWithProvider,
  resolveProviderAdapter,
  streamWithProvider,
} from "../../ai-core/provider-adapters/index.js";