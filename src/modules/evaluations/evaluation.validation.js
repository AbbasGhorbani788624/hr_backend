const uuid = { type: "string", format: "uuid" };

export const companyIdParamsSchema = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: uuid,
  },
};

export const cycleIdParamsSchema = {
  type: "object",
  required: ["companyId", "cycleId"],
  additionalProperties: false,
  properties: {
    companyId: uuid,
    cycleId: uuid,
  },
};

export const cycleParticipantIdParamsSchema = {
  type: "object",
  required: ["companyId", "participantId"],
  additionalProperties: false,
  properties: {
    companyId: uuid,
    participantId: uuid,
  },
};

export const cycleEvaluateeParamsSchema = {
  type: "object",
  required: ["companyId", "cycleId", "evaluateeEmployeeId"],
  additionalProperties: false,
  properties: {
    companyId: uuid,
    cycleId: uuid,
    evaluateeEmployeeId: uuid,
  },
};

export const assignmentIdParamsSchema = {
  type: "object",
  required: ["companyId", "assignmentId"],
  additionalProperties: false,
  properties: {
    companyId: uuid,
    assignmentId: uuid,
  },
};

export const participantAssignmentParamsSchema = {
  type: "object",
  required: ["companyId", "participantId", "assignmentId"],
  additionalProperties: false,
  properties: {
    companyId: uuid,
    participantId: uuid,
    assignmentId: uuid,
  },
};

export const assignmentIdOnlyParamsSchema = {
  type: "object",
  required: ["assignmentId"],
  additionalProperties: false,
  properties: {
    assignmentId: uuid,
  },
};

const dateOnly = { type: "string", format: "date" };
const dateTime = { type: "string", format: "date-time" };

const relationships = [
  "TOP_DOWN",
  "BOTTOM_UP",
  "PEER",
  "INTERNAL_CUSTOMER",
  "EXTERNAL_CUSTOMER",
];

export const createCycleBodySchema = {
  type: "object",
  required: [
    "name",
    "purpose",
    "startDate",
    "endDate",
    "initialEndsAt",
    "duringEndsAt",
    "finalEndsAt",
  ],
  additionalProperties: false,
  properties: {
    name: { type: "string", minLength: 1, maxLength: 300 },
    description: { type: "string", maxLength: 5000 },
    purpose: { type: "string", minLength: 1, maxLength: 500 },
    startDate: dateOnly,
    endDate: dateOnly,
    initialEndsAt: dateTime,
    duringEndsAt: dateTime,
    finalEndsAt: dateTime,
    formTemplateByRelationship: {
      type: "object",
      additionalProperties: uuid,
    },
    enabledRelationships: {
      type: "array",
      minItems: 1,
      maxItems: 5,
      uniqueItems: true,
      items: { type: "string", enum: relationships },
    },
  },
};

export const updateCycleBodySchema = {
  type: "object",
  additionalProperties: false,
  minProperties: 1,
  properties: {
    name: { type: "string", minLength: 1, maxLength: 300 },
    description: { type: ["string", "null"], maxLength: 5000 },
    purpose: { type: ["string", "null"], maxLength: 500 },
    startDate: dateOnly,
    endDate: dateOnly,
    initialEndsAt: dateTime,
    duringEndsAt: dateTime,
    finalEndsAt: dateTime,
    formTemplateByRelationship: {
      type: "object",
      additionalProperties: uuid,
    },
    enabledRelationships: {
      type: "array",
      minItems: 1,
      maxItems: 5,
      uniqueItems: true,
      items: { type: "string", enum: relationships },
    },
  },
};

const participantSelectionProperties = {
  relationship: { type: "string", enum: relationships },
  departmentIds: {
    type: "array",
    items: uuid,
    maxItems: 200,
  },
  employeeIds: {
    type: "array",
    items: uuid,
    maxItems: 5000,
  },
  includeDescendants: { type: "boolean" },
  bottomUpAllEvaluateUnitManager: { type: "boolean" },
  topDownAllEvaluatedByUnitManager: { type: "boolean" },
  topDownDelegatedEvaluatorEmployeeId: uuid,
  topDownDepartmentScopes: {
    type: "array",
    maxItems: 200,
    items: {
      type: "object",
      required: ["departmentId", "includeDescendants"],
      additionalProperties: false,
      properties: {
        departmentId: uuid,
        includeDescendants: { type: "boolean" },
      },
    },
  },
};

export const previewParticipantsBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    ...participantSelectionProperties,
    allEligible: { type: "boolean" },
    startDate: { type: "string", format: "date" },
  },
};

const assignmentPairInputSchema = {
  type: "object",
  required: ["evaluateeEmployeeId"],
  additionalProperties: false,
  properties: {
    evaluateeEmployeeId: uuid,
    evaluatorEmployeeId: uuid,
    source: {
      type: "string",
      enum: [
        "POSITION_MANAGER",
        "POSITION_HIERARCHY",
        "DEPARTMENT_MANAGER",
        "UNIT_DELEGATED",
        "MANUAL",
      ],
    },
    externalContact: {
      type: "object",
      required: ["displayName", "email"],
      additionalProperties: false,
      properties: {
        displayName: { type: "string", minLength: 1, maxLength: 200 },
        email: { type: "string", format: "email", maxLength: 255 },
        organization: { type: "string", maxLength: 300 },
        phone: { type: "string", maxLength: 50 },
      },
    },
  },
};

export const syncParticipantsBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    relationship: { type: "string", enum: relationships },
    assignments: {
      type: "array",
      items: assignmentPairInputSchema,
      maxItems: 10000,
    },
    allEligible: { type: "boolean" },
    departmentIds: participantSelectionProperties.departmentIds,
    bottomUpAllEvaluateUnitManager: { type: "boolean" },
    topDownAllEvaluatedByUnitManager: { type: "boolean" },
  },
};

export const eligibleEvaluatorsQuerySchema = {
  type: "object",
  required: ["evaluateeEmployeeId", "relationship", "startDate"],
  additionalProperties: false,
  properties: {
    evaluateeEmployeeId: uuid,
    relationship: {
      type: "string",
      enum: [
        "TOP_DOWN",
        "BOTTOM_UP",
        "PEER",
        "INTERNAL_CUSTOMER",
        "EXTERNAL_CUSTOMER",
      ],
    },
    search: { type: "string", maxLength: 200 },
    page: { type: "integer", minimum: 1, maximum: 1000 },
    limit: { type: "integer", minimum: 1, maximum: 100 },
    startDate: dateOnly,
    departmentIds: {
      type: "array",
      items: uuid,
      maxItems: 200,
    },
    currentEvaluatorId: uuid,
    topDownAllEvaluatedByUnitManager: { type: "boolean" },
  },
};

const adminFormRelationships = [
  "BOTTOM_UP",
  "PEER",
  "INTERNAL_CUSTOMER",
  "EXTERNAL_CUSTOMER",
];

const questionTypes = [
  "TEXT",
  "SINGLE_CHOICE",
  "MULTIPLE_CHOICE",
  "YES_NO",
  "RATING_SCALE",
];

export const templateIdParamsSchema = {
  type: "object",
  required: ["companyId", "templateId"],
  additionalProperties: false,
  properties: {
    companyId: uuid,
    templateId: uuid,
  },
};

export const createFormTemplateBodySchema = {
  type: "object",
  required: ["title"],
  additionalProperties: false,
  properties: {
    relationship: { type: "string", enum: adminFormRelationships },
    title: { type: "string", minLength: 1, maxLength: 300 },
  },
};

export const listFormTemplatesQuerySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    relationship: { type: "string", enum: adminFormRelationships },
    status: { type: "string", enum: ["DRAFT", "PUBLISHED"] },
    q: { type: "string", maxLength: 200 },
    page: { type: "integer", minimum: 1 },
    pageSize: { type: "integer", minimum: 1, maximum: 50 },
  },
};

export const pickFormTemplatesQuerySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    q: { type: "string", maxLength: 200 },
    limit: { type: "integer", minimum: 1, maximum: 50 },
  },
};

export const updateFormTemplateBodySchema = {
  type: "object",
  additionalProperties: false,
  minProperties: 1,
  properties: {
    title: { type: "string", minLength: 1, maxLength: 300 },
  },
};

const questionInputSchema = {
  type: "object",
  required: ["questionType", "prompt"],
  additionalProperties: false,
  properties: {
    questionType: { type: "string", enum: questionTypes },
    prompt: { type: "string", minLength: 1, maxLength: 5000 },
    required: { type: "boolean" },
    config: { type: "object" },
  },
};

export const replaceFormTemplateQuestionsBodySchema = {
  type: "object",
  required: ["questions"],
  additionalProperties: false,
  properties: {
    questions: {
      type: "array",
      maxItems: 200,
      items: questionInputSchema,
    },
  },
};

const ratingLevelSchema = {
  type: "object",
  required: ["score", "label", "description"],
  additionalProperties: false,
  properties: {
    score: { type: "integer", minimum: 1, maximum: 5 },
    label: { type: "string", minLength: 1, maxLength: 120 },
    description: { type: "string", minLength: 1, maxLength: 2000 },
  },
};

const goalInputSchema = {
  type: "object",
  required: ["title", "successCriteria", "ratingScale"],
  additionalProperties: false,
  properties: {
    id: { type: "string", format: "uuid" },
    title: { type: "string", minLength: 1, maxLength: 300 },
    successCriteria: { type: "string", minLength: 1, maxLength: 5000 },
    ratingScale: {
      type: "object",
      required: ["levels"],
      additionalProperties: false,
      properties: {
        levels: {
          type: "array",
          minItems: 5,
          maxItems: 5,
          items: ratingLevelSchema,
        },
      },
    },
  },
};

export const suggestGoalsBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    userPrompt: { type: "string", maxLength: 4000 },
    goalCount: { type: "integer", minimum: 2, maximum: 20 },
  },
};

export const evidenceIdParamsSchema = {
  type: "object",
  required: ["companyId", "assignmentId", "evidenceId"],
  additionalProperties: false,
  properties: {
    companyId: uuid,
    assignmentId: uuid,
    evidenceId: uuid,
  },
};

export const createInteractionBodySchema = {
  type: "object",
  required: ["rawContent"],
  additionalProperties: false,
  properties: {
    rawContent: { type: "string", minLength: 3, maxLength: 8000 },
  },
};

export const createEvidenceBodySchema = {
  type: "object",
  required: ["title"],
  additionalProperties: false,
  properties: {
    title: { type: "string", minLength: 1, maxLength: 300 },
    description: { type: "string", maxLength: 8000 },
    category: {
      type: "string",
      enum: ["ACTIVITY", "ACHIEVEMENT", "OBSERVATION", "OTHER"],
    },
    fileId: { type: "string", format: "uuid" },
  },
};

export const updateEvidenceBodySchema = {
  type: "object",
  additionalProperties: false,
  minProperties: 1,
  properties: {
    title: { type: "string", minLength: 1, maxLength: 300 },
    description: { type: ["string", "null"], maxLength: 8000 },
    category: {
      type: "string",
      enum: ["ACTIVITY", "ACHIEVEMENT", "OBSERVATION", "OTHER"],
    },
    fileId: { type: ["string", "null"], format: "uuid" },
  },
};

export const generateSelfAssessmentBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    userPrompt: { type: "string", maxLength: 4000 },
  },
};

export const assignmentAiMessagesQuerySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    limit: { type: "integer", minimum: 1, maximum: 100 },
    /** @deprecated Use `before` for older pages (newest-first listing). */
    cursor: { type: "string", maxLength: 64 },
    before: { type: "string", maxLength: 64 },
  },
};

const goalChatContextBodySchema = {
  type: "object",
  additionalProperties: false,
  required: ["goalId", "criterionKind"],
  properties: {
    goalId: { type: "string", format: "uuid" },
    criterionKind: { type: "string", enum: ["SUCCESS", "LEVEL"] },
    levelScore: { type: "integer", minimum: 1, maximum: 5 },
  },
};

export const postAssignmentAiMessageBodySchema = {
  type: "object",
  required: ["content"],
  additionalProperties: false,
  properties: {
    content: { type: "string", minLength: 1, maxLength: 8000 },
    retryHumanMessageId: { type: "string", minLength: 8, maxLength: 64 },
    replyToAiMessageId: { type: "string", minLength: 8, maxLength: 64 },
    goalChatContext: goalChatContextBodySchema,
  },
};

export const selfAssessmentResponsesBodySchema = {
  type: "object",
  required: ["responses"],
  additionalProperties: false,
  properties: {
    responses: { type: "object" },
  },
};

export const submitSelfAssessmentBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    responses: { type: "object" },
  },
};

export const generateFinalFormBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    userPrompt: { type: "string", maxLength: 4000 },
  },
};

export const finalFormResponsesBodySchema = {
  type: "object",
  required: ["responses"],
  additionalProperties: false,
  properties: {
    responses: { type: "object" },
  },
};

export const submitFinalFormBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    responses: { type: "object" },
  },
};

export const externalFinalFormResponsesBodySchema = {
  type: "object",
  required: ["responses"],
  additionalProperties: false,
  properties: {
    responses: { type: "object" },
  },
};

export const submitExternalFinalFormBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    responses: { type: "object" },
  },
};

export const runAnalysisBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    forceRetry: { type: "boolean" },
  },
};

export const syncFinalAnalysisChatBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    forceRetry: { type: "boolean" },
  },
};

export const issueExternalAccessBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    expiresAt: { type: "string", format: "date-time" },
    revokeExisting: { type: "boolean" },
  },
};

export const replaceGoalsBodySchema = {
  type: "object",
  required: ["goals"],
  additionalProperties: false,
  properties: {
    goals: {
      type: "array",
      minItems: 1,
      maxItems: 20,
      items: goalInputSchema,
    },
  },
};

export const rejectGoalsBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    reason: { type: "string", maxLength: 2000 },
  },
};

export const approveGoalsBodySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    note: { type: "string", maxLength: 2000 },
  },
};

export const updateAssignmentBodySchema = {
  type: "object",
  additionalProperties: false,
  minProperties: 1,
  properties: {
    relationship: { type: "string", enum: relationships },
    evaluatorEmployeeId: { type: ["string", "null"], format: "uuid" },
    evaluatorExternalContactId: { type: ["string", "null"], format: "uuid" },
    clearEvaluator: { type: "boolean" },
  },
};

const developmentHorizons = [
  "ONE_MONTH",
  "ONE_TO_THREE_MONTHS",
  "THREE_TO_SIX_MONTHS",
  "SIX_TO_TWELVE_MONTHS",
  "TWELVE_TO_TWENTY_FOUR_MONTHS",
];

export const generateDevelopmentActionsBodySchema = {
  type: "object",
  required: ["horizon"],
  additionalProperties: false,
  properties: {
    contextNotes: { type: "string", maxLength: 8000 },
    horizon: { type: "string", enum: developmentHorizons },
  },
};

export const patchDevelopmentActionDatesBodySchema = {
  type: "object",
  required: ["updates"],
  additionalProperties: false,
  properties: {
    updates: {
      type: "array",
      minItems: 1,
      maxItems: 30,
      items: {
        type: "object",
        required: ["actionId", "startDate", "endDate"],
        additionalProperties: false,
        properties: {
          actionId: uuid,
          startDate: dateOnly,
          endDate: dateOnly,
          prerequisiteActionId: {
            anyOf: [{ type: "null" }, uuid],
          },
        },
      },
    },
  },
};

const developmentPlanStatuses = [
  "NOT_REQUESTED",
  "GENERATING_NARRATIVE",
  "NARRATIVE_READY",
  "GENERATING_ACTIONS",
  "ACTIONS_DRAFT",
  "LOCKED",
  "FAILED",
];

export const listDevelopmentPlanActionCatalogQuerySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    q: { type: "string", maxLength: 200 },
    planStatus: { type: "string", enum: developmentPlanStatuses },
    page: { type: "integer", minimum: 1, maximum: 500 },
    pageSize: { type: "integer", minimum: 5, maximum: 50 },
  },
};

export const patchDevelopmentActionProgressBodySchema = {
  type: "object",
  required: ["progressPercent"],
  additionalProperties: false,
  properties: {
    progressPercent: { type: "integer", minimum: 0, maximum: 100 },
  },
};

export const participationAdminGoalHistoryQuerySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    search: { type: "string", maxLength: 200 },
    page: { type: "integer", minimum: 1, maximum: 10_000 },
    pageSize: { type: "integer", minimum: 5, maximum: 50 },
  },
};

export const stoppedAssignmentsQuerySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    cycleId: { type: "string", format: "uuid" },
    page: { type: "integer", minimum: 1, maximum: 10_000 },
    pageSize: { type: "integer", minimum: 5, maximum: 50 },
  },
};

export const developmentActionIdParamsSchema = {
  type: "object",
  required: ["companyId", "assignmentId", "actionId"],
  additionalProperties: false,
  properties: {
    companyId: uuid,
    assignmentId: uuid,
    actionId: uuid,
  },
};