import { createError } from "../../errors/error.js";

export const SELF_ASSESSMENT_FORM_AI_CONTEXT_KIND =
  "SELF_ASSESSMENT_FORM_GENERATION";

export const SELF_ASSESSMENT_FORM_AI_CONTEXT_TOP_KEYS = [
  "contextKind",
  "subjectRole",
  "messageSenderIsEvaluatee",
  "messageSenderRole",
  "lockedGoals",
  "org",
  "evaluateeNote",
];

export const SELF_ASSESSMENT_FORM_AI_ORG_KEYS = [
  "workUnitName",
  "positionTitle",
  "jobTitle",
];

const LOCKED_GOAL_KEYS = ["title", "successCriteria", "ratingScale"];
const ALLOWED_SENDER_ROLES = new Set(["EVALUATEE", "EVALUATOR"]);

const FORBIDDEN_SNAPSHOT_KEYS = [
  "assignmentId",
  "evaluateeEmployeeId",
  "relationship",
  "orgSnapshot",
  "userPrompt",
  "capturedAt",
];

const normalizeSenderRole = (messageSenderRole) => {
  const role = String(messageSenderRole ?? "EVALUATEE").toUpperCase();
  if (!ALLOWED_SENDER_ROLES.has(role)) {
    throw createError("نقش فرستنده نامعتبر است", 500, "SELF_ASSESSMENT_AI_CONTEXT");
  }
  return role;
};

const mapLockedGoals = (lockedGoals) =>
  (lockedGoals ?? []).map((goal) => ({
    title: goal.title,
    successCriteria: goal.successCriteria,
    ratingScale: goal.ratingScale,
  }));

const mapOrgFromSnapshot = (orgSnapshot) => {
  const position =
    orgSnapshot &&
    typeof orgSnapshot === "object" &&
    !Array.isArray(orgSnapshot)
      ? orgSnapshot.position
      : null;
  const job =
    orgSnapshot && typeof orgSnapshot === "object" && !Array.isArray(orgSnapshot)
      ? orgSnapshot.job
      : null;

  return {
    workUnitName:
      position &&
      typeof position === "object" &&
      !Array.isArray(position) &&
      typeof position.workDepartmentName === "string"
        ? position.workDepartmentName
        : null,
    positionTitle:
      position &&
      typeof position === "object" &&
      !Array.isArray(position) &&
      typeof position.positionTitle === "string"
        ? position.positionTitle
        : null,
    jobTitle:
      job &&
      typeof job === "object" &&
      !Array.isArray(job) &&
      typeof job.jobTitle === "string"
        ? job.jobTitle
        : null,
  };
};

export const buildSelfAssessmentFormAiContext = ({
  lockedGoals,
  orgSnapshot,
  evaluateeNote,
  messageSenderRole = "EVALUATEE",
}) => {
  const senderRole = normalizeSenderRole(messageSenderRole);
  const note =
    typeof evaluateeNote === "string" && evaluateeNote.trim()
      ? evaluateeNote.trim()
      : null;

  return {
    contextKind: SELF_ASSESSMENT_FORM_AI_CONTEXT_KIND,
    subjectRole: "EVALUATEE",
    messageSenderIsEvaluatee: senderRole === "EVALUATEE",
    messageSenderRole: senderRole,
    lockedGoals: mapLockedGoals(lockedGoals),
    org: mapOrgFromSnapshot(orgSnapshot),
    evaluateeNote: note,
  };
};

export const assertSelfAssessmentFormAiContextShape = (dto) => {
  if (!dto || typeof dto !== "object" || Array.isArray(dto)) {
    throw createError("ساختار context نامعتبر است", 500, "SELF_ASSESSMENT_AI_CONTEXT");
  }

  for (const key of FORBIDDEN_SNAPSHOT_KEYS) {
    if (key in dto) {
      throw createError(
        `فیلد ممنوع در context: ${key}`,
        500,
        "SELF_ASSESSMENT_AI_CONTEXT",
      );
    }
  }

  const topKeys = Object.keys(dto).sort();
  const expected = [...SELF_ASSESSMENT_FORM_AI_CONTEXT_TOP_KEYS].sort();
  if (topKeys.join("\0") !== expected.join("\0")) {
    throw createError(
      "فیلدهای context خارج از قرارداد هستند",
      500,
      "SELF_ASSESSMENT_AI_CONTEXT",
    );
  }

  const orgKeys = Object.keys(dto.org).sort();
  const expectedOrg = [...SELF_ASSESSMENT_FORM_AI_ORG_KEYS].sort();
  if (orgKeys.join("\0") !== expectedOrg.join("\0")) {
    throw createError(
      "فیلدهای org خارج از قرارداد هستند",
      500,
      "SELF_ASSESSMENT_AI_CONTEXT",
    );
  }

  for (const goal of dto.lockedGoals ?? []) {
    const goalKeys = Object.keys(goal).sort();
    const expectedGoal = [...LOCKED_GOAL_KEYS].sort();
    if (goalKeys.join("\0") !== expectedGoal.join("\0")) {
      throw createError(
        "فیلدهای هدف خارج از قرارداد هستند",
        500,
        "SELF_ASSESSMENT_AI_CONTEXT",
      );
    }
  }

  return dto;
};