export const ASSIGNMENT_AI_OUTCOMES = {
  MESSAGE_ONLY: "MESSAGE_ONLY",
  FORM_CREATED: "FORM_CREATED",
  AI_FAILED: "AI_FAILED",
  REJECTED: "REJECTED",
};

export const ASSIGNMENT_AI_ERROR_CATEGORIES = {
  NONE: "NONE",
  USER: "USER",
  APP: "APP",
  AI_PROVIDER: "AI_PROVIDER",
};

const AI_PROVIDER_ERROR_CODES = new Set([
  "SELF_ASSESSMENT_AI_EMPTY",
  "SELF_ASSESSMENT_AI_ERROR",
  "AI_RATE_LIMIT",
  "AI_TIMEOUT",
  "AI_SERVICE_NOT_CONFIGURED",
  "EVAL_GOAL_AI_PROVIDER_ERROR",
  "FINAL_FORM_AI_ERROR",
  "FINAL_FORM_AI_EMPTY",
  "FINAL_FORM_AI_TRUNCATED",
  "FINAL_FORM_AI_MALFORMED",
]);

export const classifyAssignmentAiErrorCategory = (error) => {
  if (!error) {
    return ASSIGNMENT_AI_ERROR_CATEGORIES.AI_PROVIDER;
  }
  const code = String(error.code ?? "").trim();
  if (AI_PROVIDER_ERROR_CODES.has(code)) {
    return ASSIGNMENT_AI_ERROR_CATEGORIES.AI_PROVIDER;
  }
  const status = error.statusCode ?? error.status;
  if (status >= 400 && status < 500) {
    return ASSIGNMENT_AI_ERROR_CATEGORIES.USER;
  }
  if (code === "INTERNAL_ERROR" || status >= 500) {
    return ASSIGNMENT_AI_ERROR_CATEGORIES.APP;
  }
  return ASSIGNMENT_AI_ERROR_CATEGORIES.AI_PROVIDER;
};

export const buildAssignmentAiMessageApiResponse = ({
  humanMessage,
  aiMessage = null,
  providerError = false,
  outcome,
  errorCategory,
  errorCode = null,
  aiRunId = null,
}) => {
  const resolvedOutcome =
    outcome ??
    (providerError
      ? ASSIGNMENT_AI_OUTCOMES.AI_FAILED
      : ASSIGNMENT_AI_OUTCOMES.MESSAGE_ONLY);
  const resolvedCategory =
    errorCategory ??
    (providerError
      ? ASSIGNMENT_AI_ERROR_CATEGORIES.AI_PROVIDER
      : ASSIGNMENT_AI_ERROR_CATEGORIES.NONE);

  return {
    humanMessage,
    aiMessage,
    providerError: Boolean(providerError),
    outcome: resolvedOutcome,
    errorCategory: resolvedCategory,
    errorCode: errorCode ?? null,
    aiRunId: aiRunId ?? null,
    humanMessageId: humanMessage?.id ?? null,
  };
};