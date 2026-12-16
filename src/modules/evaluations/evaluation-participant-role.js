import { createError } from "../../errors/error.js";

export const resolveAssignmentParticipantRole = (assignment, actorEmployeeId) => {
  if (actorEmployeeId === assignment.evaluateeEmployeeId) {
    return "EVALUATEE";
  }
  if (actorEmployeeId === assignment.evaluatorEmployeeId) {
    return "EVALUATOR";
  }
  throw createError(
    "فقط ارزیاب یا ارزیابی‌شونده این تخصیص مجاز است",
    403,
    "PARTICIPATION_REQUIRED",
  );
};

export const participantRoleToEvidenceSource = (participantRole) => {
  if (participantRole === "EVALUATEE") {
    return "EVALUATEE";
  }
  return "EVALUATOR";
};