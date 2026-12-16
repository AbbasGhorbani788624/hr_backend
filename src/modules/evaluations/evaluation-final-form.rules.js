import { createError } from "../../errors/error.js";

/** Who must submit the final form for this assignment relationship. */
export const getFinalFormSubmitterRole = (relationship) =>
  relationship === "TOP_DOWN" ? "EVALUATEE" : "EVALUATOR";

export const assignmentRequiresExternalSubmitter = (assignment) =>
  Boolean(assignment?.evaluatorExternalContactId) && !assignment?.evaluatorEmployeeId;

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