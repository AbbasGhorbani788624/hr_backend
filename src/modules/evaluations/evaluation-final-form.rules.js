import { createError } from "../../errors/error.js";
import { UNIT_DELEGATED_ASSIGNMENT_SOURCE } from "./evaluation-cycle-participant-primary.js";

const assignmentSourceFromSnapshot = (orgSnapshot) => {
  if (!orgSnapshot || typeof orgSnapshot !== "object") {
    return null;
  }
  const source = /** @type {{ assignmentSource?: string }} */ (orgSnapshot)
    .assignmentSource;
  return typeof source === "string" ? source : null;
};

export const isUnitDelegatedTopDownAssignment = (assignment) =>
  assignment?.relationship === "TOP_DOWN" &&
  assignmentSourceFromSnapshot(assignment?.orgSnapshot) ===
    UNIT_DELEGATED_ASSIGNMENT_SOURCE;

/**
 * Who must submit the final form — derived from assignment only (not client input).
 * @param {{ relationship?: string | null, orgSnapshot?: unknown, evaluatorEmployeeId?: string | null } | string} assignmentOrRelationship
 * @returns {"EVALUATOR" | "EVALUATEE"}
 */
export const getFinalFormSubmitterRole = (assignmentOrRelationship) => {
  if (typeof assignmentOrRelationship === "string") {
    if (assignmentOrRelationship === "TOP_DOWN") {
      return "EVALUATEE";
    }
    return "EVALUATOR";
  }

  const assignment = assignmentOrRelationship;
  if (assignment?.relationship === "TOP_DOWN") {
    return assignment?.evaluatorEmployeeId ? "EVALUATOR" : "EVALUATEE";
  }
  return "EVALUATOR";
};

/**
 * @returns {{
 *   formStrategy: "GOAL_DERIVED" | "ADMIN_TEMPLATE",
 *   submitterRole: "EVALUATOR" | "EVALUATEE",
 *   usesChatFinalForm: boolean,
 * }}
 */
export const resolveFinalFormPolicy = (assignment) => {
  const relationship = assignment?.relationship ?? null;
  const hasInternalEvaluator = Boolean(assignment?.evaluatorEmployeeId);
  const externalOnly = assignmentRequiresExternalSubmitter(assignment);

  if (relationship === "TOP_DOWN") {
    return {
      formStrategy: "GOAL_DERIVED",
      submitterRole: hasInternalEvaluator ? "EVALUATOR" : "EVALUATEE",
      usesChatFinalForm: hasInternalEvaluator && !externalOnly,
    };
  }
  if (
    relationship === "BOTTOM_UP" ||
    relationship === "PEER" ||
    relationship === "INTERNAL_CUSTOMER" ||
    relationship === "EXTERNAL_CUSTOMER"
  ) {
    return {
      formStrategy: "ADMIN_TEMPLATE",
      submitterRole: "EVALUATOR",
      usesChatFinalForm: hasInternalEvaluator && !externalOnly,
    };
  }
  return {
    formStrategy: "ADMIN_TEMPLATE",
    submitterRole: "EVALUATOR",
    usesChatFinalForm: hasInternalEvaluator && !externalOnly,
  };
};

export const assignmentRequiresExternalSubmitter = (assignment) =>
  Boolean(assignment?.evaluatorExternalContactId) &&
  !assignment?.evaluatorEmployeeId;

/** Blocks internal employees from submitting when an external evaluator owns the assignment. */
export const assertInternalUserMaySubmitFinalForm = (assignment) => {
  if (assignmentRequiresExternalSubmitter(assignment)) {
    throw createError(
      "ارزیاب خارجی باید فرم را از طریق لینک دعوت ارسال کند",
      403,
      "EXTERNAL_SUBMITTER_REQUIRED",
    );
  }
};