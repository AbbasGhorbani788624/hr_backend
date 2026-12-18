/**
 * Independent Generative UI / AI engine (no routes, sessions, or HR domain).
 */
export {
  ChatServiceError,
  GENERATIVE_UI_STRUCTURED_OUTPUT_NAME,
  GENERATIVE_UI_SUPPORTED_BLOCK_TYPES,
  createStreamTerminalErrorEvent,
  generateChatBlocks,
  generateChatCompletion,
  streamChatEvents,
  streamChatResponse,
} from "./generative-ui-engine.service.js";

export {
  AI_RESPONSE_SCHEMA_VERSION,
  SUPPORTED_AI_RESPONSE_SCHEMA_VERSIONS,
  ResponseNormalizationError,
  normalizeAIResponse,
  validateAIResponse,
  validateAIResponseError,
} from "./content-normalizer.js";

export {
  ProviderAdapterError,
  generateWithProvider,
  resolveProviderAdapter,
  streamWithProvider,
} from "./provider-adapters/index.js";

export { extractPlainTextFromLegacyBlocks } from "./block-text.js";

export {
  ProviderAdapterError as DomainProviderAdapterError,
  generateDomainStructuredOutput,
} from "./domain-structured-generate.service.js";