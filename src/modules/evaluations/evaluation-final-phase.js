import { createError } from "../../errors/error.js";

export const isFinalPhaseOpenForAi = (assignment, now = new Date()) => {
  if (assignment.status !== "ACTIVE" || assignment.currentPhase !== "FINAL") {
    return false;
  }
  const finalPhase = assignment.phases?.find((p) => p.phase === "FINAL");
  if (!finalPhase || finalPhase.status !== "OPEN") {
    return false;
  }
  const closesAt = new Date(finalPhase.closesAt);
  return now <= closesAt;
};

export const assertAssignmentFinalPhaseOpen = (assignment, now = new Date()) => {
  if (assignment.status !== "ACTIVE") {
    throw createError("تخصیص در وضعیت فعال نیست", 409, "ASSIGNMENT_NOT_ACTIVE");
  }
  if (assignment.currentPhase !== "FINAL") {
    throw createError(
      "فرم نهایی فقط در مرحله FINAL مجاز است",
      409,
      "ASSIGNMENT_NOT_IN_FINAL",
    );
  }

  const finalPhase = assignment.phases?.find((p) => p.phase === "FINAL");
  if (!finalPhase || finalPhase.status !== "OPEN") {
    throw createError("مرحله نهایی باز نیست", 409, "FINAL_PHASE_CLOSED");
  }

  const closesAt = new Date(finalPhase.closesAt);
  if (now > closesAt) {
    throw createError(
      "مهلت مرحله پایان دوره به پایان رسیده است",
      409,
      "FINAL_PHASE_CLOSED",
    );
  }
};