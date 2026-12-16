import { createError } from "../../errors/error.js";

export const assertAssignmentDuringPhaseOpen = (assignment, now = new Date()) => {
  if (assignment.status !== "ACTIVE") {
    throw createError("تخصیص در وضعیت فعال نیست", 409, "ASSIGNMENT_NOT_ACTIVE");
  }
  if (assignment.currentPhase !== "DURING") {
    throw createError(
      "تعامل حین دوره فقط در مرحله DURING مجاز است",
      409,
      "ASSIGNMENT_NOT_IN_DURING",
    );
  }

  const duringPhase = assignment.phases?.find((p) => p.phase === "DURING");
  if (!duringPhase || duringPhase.status !== "OPEN") {
    throw createError("مرحله حین دوره باز نیست", 409, "DURING_PHASE_CLOSED");
  }

  const closesAt = new Date(duringPhase.closesAt);
  if (now > closesAt) {
    throw createError("مهلت مرحله حین دوره به پایان رسیده است", 409, "DURING_PHASE_CLOSED");
  }
};

export const isDuringPhaseOpen = (assignment, now = new Date()) => {
  try {
    assertAssignmentDuringPhaseOpen(assignment, now);
    return true;
  } catch {
    return false;
  }
};