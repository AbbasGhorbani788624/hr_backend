import { mapEvaluationProviderError } from "./evaluation-ai-provider-errors.js";

const PERSIAN_CHAR = /[\u0600-\u06FF]/;
const TECHNICAL_PATTERN =
  /Provider|API key|ECONNRESET|Prisma|ENOENT|axios|fetch failed/i;

const FALLBACK = {
  narrative: "تولید برنامه توسعه ناموفق بود",
  actions: "تولید اقدامات ناموفق بود",
};

const isSafePersianBusinessMessage = (message) => {
  const trimmed = String(message ?? "").trim();
  if (!trimmed || !PERSIAN_CHAR.test(trimmed)) {
    return false;
  }
  return !TECHNICAL_PATTERN.test(trimmed);
};

/**
 * User-facing text for narrativeError / actionsError columns (no raw provider text).
 * @param {"narrative" | "actions"} phase
 */
export const userFacingDevelopmentPlanErrorMessage = (error, phase) => {
  const fallback = FALLBACK[phase] ?? FALLBACK.narrative;

  if (error?.statusCode && isSafePersianBusinessMessage(error.message)) {
    return String(error.message).trim();
  }

  const mapped = mapEvaluationProviderError(error, "developmentPlan");
  if (mapped?.message && isSafePersianBusinessMessage(mapped.message)) {
    return mapped.message;
  }

  return fallback;
};

export const logDevelopmentPlanOperationFailure = (logger, context, error) => {
  logger.error(
    {
      ...context,
      error: {
        name: error?.name ?? null,
        code: error?.code ?? null,
        statusCode: error?.statusCode ?? null,
        providerKind:
          error?.name === "ProviderAdapterError" ? error.kind ?? null : null,
      },
    },
    context.operation ?? "development_plan_operation_failed",
  );
};