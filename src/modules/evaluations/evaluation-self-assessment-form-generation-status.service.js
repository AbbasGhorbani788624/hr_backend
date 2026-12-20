import {
  ASSIGNMENT_AI_ERROR_CATEGORIES,
  classifyAssignmentAiErrorCategory,
} from "./evaluation-assignment-ai-outcome.service.js";

const KNOWN_AI_ERROR_CODES = new Set([
  "SELF_ASSESSMENT_AI_EMPTY",
  "SELF_ASSESSMENT_AI_ERROR",
  "EMPTY_AI_OUTPUT",
]);

const normalizeRunErrorCode = (errorField) => {
  const raw = String(errorField ?? "").trim();
  if (!raw) return "SELF_ASSESSMENT_AI_ERROR";
  if (KNOWN_AI_ERROR_CODES.has(raw)) {
    return raw === "EMPTY_AI_OUTPUT" ? "SELF_ASSESSMENT_AI_EMPTY" : raw;
  }
  if (raw.includes("SELF_ASSESSMENT") || raw.includes("AI")) {
    return "SELF_ASSESSMENT_AI_ERROR";
  }
  return "SELF_ASSESSMENT_AI_ERROR";
};

export const loadLastSelfAssessmentFormGenerationForApi = async (
  prisma,
  { companyId, assignmentId },
) => {
  const run = await prisma.evaluationAiRun.findFirst({
    where: {
      companyId,
      assignmentId,
      kind: "SELF_ASSESSMENT_FORM",
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      status: true,
      error: true,
      updatedAt: true,
      createdAt: true,
    },
  });

  if (!run) {
    return null;
  }

  if (run.status === "FAILED") {
    return {
      status: "FAILED",
      aiRunId: run.id,
      failedAt: run.updatedAt.toISOString(),
      errorCode: normalizeRunErrorCode(run.error),
      category: ASSIGNMENT_AI_ERROR_CATEGORIES.AI_PROVIDER,
    };
  }

  if (run.status === "RUNNING") {
    return {
      status: "RUNNING",
      aiRunId: run.id,
      failedAt: null,
      errorCode: null,
      category: ASSIGNMENT_AI_ERROR_CATEGORIES.NONE,
    };
  }

  return null;
};

export const resolveSelfAssessmentFormFailureMeta = async (
  prisma,
  { companyId, assignmentId, handlerError },
) => {
  const fromError = {
    aiRunId: handlerError?.details?.aiRunId ?? null,
    errorCode: handlerError?.code ?? null,
    errorCategory: handlerError
      ? null
      : ASSIGNMENT_AI_ERROR_CATEGORIES.AI_PROVIDER,
  };

  const lastFailed = await loadLastSelfAssessmentFormGenerationForApi(prisma, {
    companyId,
    assignmentId,
  });

  const aiRunId = fromError.aiRunId ?? lastFailed?.aiRunId ?? null;
  const errorCode =
    fromError.errorCode ??
    (lastFailed?.status === "FAILED" ? lastFailed.errorCode : null) ??
    "SELF_ASSESSMENT_AI_ERROR";

  return {
    aiRunId,
    errorCode,
    errorCategory: classifyAssignmentAiErrorCategory(handlerError),
  };
};