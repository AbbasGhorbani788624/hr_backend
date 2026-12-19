import {
  ProviderAdapterError,
  generateWithProvider,
  resolveProviderAdapter,
} from "./provider-adapters/index.js";

/**
 * Domain Structured JSON profile (not Generative UI blocks).
 */
export async function generateDomainStructuredOutput(
  {
    systemPrompt,
    messages,
    structuredOutput,
    maxOutputTokens,
    timeoutMs,
    extraRequestBody,
    env = process.env,
    fetchImpl = globalThis.fetch,
    signal,
  },
) {
  const { adapter, config } = resolveProviderAdapter(env);
  const providerResult = await generateWithProvider(
    adapter,
    config,
    {
      systemPrompt,
      messages,
      maxOutputTokens,
      ...(extraRequestBody ? { extraRequestBody } : {}),
      structuredOutput,
    },
    { fetchImpl, timeoutMs, signal },
  );

  return {
    structuredOutput: providerResult?.structuredOutput ?? null,
    model: providerResult?.model ?? config.model ?? null,
    usage: providerResult?.usage ?? null,
    parts: providerResult?.parts ?? null,
    rawProviderResponse: providerResult?.rawProviderResponse ?? null,
    httpStatus: providerResult?.httpStatus ?? null,
    providerModel: config.model ?? null,
  };
}

export { ProviderAdapterError };