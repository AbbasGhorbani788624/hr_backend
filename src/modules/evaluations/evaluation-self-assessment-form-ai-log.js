const MAX_LOG_CHARS = 12_000;

const truncateForLog = (value) => {
  if (value == null) return null;
  let text;
  try {
    text = typeof value === "string" ? value : JSON.stringify(value);
  } catch {
    return "[unserializable]";
  }
  if (text.length <= MAX_LOG_CHARS) return text;
  return `${text.slice(0, MAX_LOG_CHARS)}…[truncated ${text.length - MAX_LOG_CHARS} chars]`;
};

export const summarizeSelfAssessmentFormProviderResult = (providerResult) => {
  if (!providerResult) {
    return { providerResult: null };
  }
  const structured = providerResult.structuredOutput ?? null;
  return {
    model: providerResult.providerModel ?? providerResult.model ?? null,
    usage: providerResult.usage ?? null,
    structuredOutput: structured,
    structuredQuestionCount: structured?.questions?.length ?? 0,
    parts: providerResult.parts ?? null,
    rawProviderResponsePreview: truncateForLog(
      providerResult.rawProviderResponse,
    ),
  };
};

/** Always logged to stderr — for diagnosing form generation failures. */
export function logSelfAssessmentFormAiFailure(phase, payload) {
  const line = `[self-assessment-form-ai] ${phase}`;
  try {
    console.error(line, JSON.stringify(payload, null, 2));
  } catch {
    console.error(line, payload);
  }
}