import { validateQuestionConfig } from "./evaluation-form-question.validation.js";

export const SELF_ASSESSMENT_DISPLAY_STATUS = {
  NOT_STARTED: "NOT_STARTED",
  DRAFT: "DRAFT",
  SUBMITTED: "SUBMITTED",
  ANALYZED: "ANALYZED",
};

export const resolveSelfAssessmentDisplayStatus = (row) => {
  if (!row) {
    return SELF_ASSESSMENT_DISPLAY_STATUS.NOT_STARTED;
  }
  if (row.status === "DRAFT") {
    return SELF_ASSESSMENT_DISPLAY_STATUS.DRAFT;
  }
  if (row.status === "ANALYZED") {
    return SELF_ASSESSMENT_DISPLAY_STATUS.ANALYZED;
  }
  return SELF_ASSESSMENT_DISPLAY_STATUS.SUBMITTED;
};

export const canEvaluatorViewSubmittedSelfAssessment = (row) =>
  Boolean(row && (row.status === "SUBMITTED" || row.status === "ANALYZED"));

/** Normalize choice option ids/labels for API clients (preserves existing option ids). */
const prepareFormSchemaForApi = (schema) => {
  if (!schema || !Array.isArray(schema.questions) || !schema.questions.length) {
    return schema;
  }
  return {
    ...schema,
    questions: schema.questions.map((question) => ({
      ...question,
      config: validateQuestionConfig(
        question.questionType,
        question.config ?? {},
      ),
    })),
  };
};

export const mapSelfAssessmentForApi = (row, { role }) => {
  const displayStatus = resolveSelfAssessmentDisplayStatus(row);
  const responsesForRead =
    row?.status === "DRAFT"
      ? (row.responses ?? {})
      : (row?.submittedResponsesSnapshot ?? row?.responses ?? {});

  const base = {
    id: row.id,
    assignmentId: row.assignmentId,
    status: row.status,
    displayStatus,
    responses: responsesForRead,
    submittedAt: row.submittedAt,
    formSnapshotId: row.formSnapshotId,
    aiRunId: row.aiRunId,
    conversationId: row.conversationId ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    formSchema: row.formSnapshot?.schema
      ? prepareFormSchemaForApi(row.formSnapshot.schema)
      : undefined,
    formSnapshotKind: row.formSnapshot?.kind ?? undefined,
    aiRun: row.aiRun ?? undefined,
    analysisError: null,
    analysis: null,
    analysisPending: false,
    analysisChatPending: false,
    analysisChatPostError: null,
    analysisChatPostedAt: row.analysisChatPostedAt ?? null,
  };

  if (row.status === "SUBMITTED" && !row.analysisOutput && !row.analysisError) {
    base.analysisPending = true;
  }
  if (
    row.status === "ANALYZED" &&
    row.analysisOutput &&
    !row.analysisChatPostedAt
  ) {
    base.analysisChatPending = true;
  }
  if (row.analysisError) {
    base.analysisError = row.analysisError;
  }
  if (row.analysisChatPostError) {
    base.analysisChatPostError = row.analysisChatPostError;
  }

  if (
    role === "evaluatee" ||
    role === "evaluator" ||
    role === "admin"
  ) {
    if (row.analysisOutput) {
      base.analysis = row.analysisOutput;
    }
  }

  if (role === "evaluator") {
    return {
      ...base,
      aiRun: undefined,
      aiRunId: undefined,
    };
  }

  return base;
};