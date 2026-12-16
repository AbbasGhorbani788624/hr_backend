import { createError } from "../../errors/error.js";
import { assertCompanyAdmin } from "../../middleware/companyAdmin.js";
import { getFinalFormSubmitterRole } from "./evaluation-final-form.rules.js";

const getActorEmployeeId = async (tx, userId, companyId) => {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      person: {
        select: {
          employee: { select: { id: true, companyId: true } },
        },
      },
    },
  });
  const employee = user?.person?.employee ?? null;
  if (!employee || employee.companyId !== companyId) {
    return null;
  }
  return employee.id;
};

export const loadAssignmentForParticipation = async (
  prisma,
  { companyId, assignmentId },
) => {
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    include: {
      cycle: true,
      phases: true,
    },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  return assignment;
};

export const assertAssignmentActiveInitialPhase = (assignment) => {
  if (assignment.status !== "ACTIVE") {
    throw createError("تخصیص در وضعیت فعال نیست", 409, "ASSIGNMENT_NOT_ACTIVE");
  }
  if (assignment.currentPhase !== "INITIAL") {
    throw createError(
      "هدف‌گذاری فقط در مرحله اولیه مجاز است",
      409,
      "ASSIGNMENT_NOT_IN_INITIAL",
    );
  }
};

export const assertInternalEmployeeEvaluator = (assignment) => {
  if (!assignment.evaluatorEmployeeId) {
    throw createError(
      "هدف‌گذاری فقط با ارزیاب داخلی پشتیبانی می‌شود",
      422,
      "INTERNAL_EVALUATOR_REQUIRED",
    );
  }
};

/** Only the assigned internal evaluator (not Company Admin alone). */
export const assertActorIsAssignmentEvaluator = async (
  tx,
  userId,
  companyId,
  assignment,
) => {
  assertInternalEmployeeEvaluator(assignment);
  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (!actorEmployeeId || actorEmployeeId !== assignment.evaluatorEmployeeId) {
    throw createError(
      "فقط ارزیاب این تخصیص می‌تواند جریان هدف را مدیریت کند",
      403,
      "EVALUATOR_REQUIRED",
    );
  }
};

export const assertActorIsAssignmentEvaluatee = async (
  tx,
  userId,
  companyId,
  assignment,
) => {
  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (!actorEmployeeId || actorEmployeeId !== assignment.evaluateeEmployeeId) {
    throw createError(
      "فقط ارزیابی‌شونده این تخصیص مجاز است",
      403,
      "EVALUATEE_REQUIRED",
    );
  }
};

export const assertActorIsEvaluateeOrEvaluator = async (
  tx,
  userId,
  companyId,
  assignment,
) => {
  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (!actorEmployeeId) {
    throw createError("دسترسی به این تخصیص مجاز نیست", 403, "FORBIDDEN");
  }
  if (
    actorEmployeeId === assignment.evaluateeEmployeeId ||
    actorEmployeeId === assignment.evaluatorEmployeeId
  ) {
    return { actorEmployeeId };
  }
  throw createError("دسترسی به این تخصیص مجاز نیست", 403, "FORBIDDEN");
};

export const assertCanReadAssignmentGoals = async (
  tx,
  userId,
  companyId,
  assignment,
) => {
  try {
    await assertCompanyAdmin(tx, userId, companyId);
    return;
  } catch {
    // party check
  }

  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (
    actorEmployeeId &&
    (actorEmployeeId === assignment.evaluateeEmployeeId ||
      actorEmployeeId === assignment.evaluatorEmployeeId)
  ) {
    return;
  }
  throw createError("دسترسی به اهداف این تخصیص مجاز نیست", 403, "FORBIDDEN");
};

export const assertCanReadSelfAssessment = async (
  tx,
  userId,
  companyId,
  assignment,
) => {
  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);

  try {
    await assertCompanyAdmin(tx, userId, companyId);
    return { actorEmployeeId, role: "admin" };
  } catch {
    // party check
  }

  if (!actorEmployeeId) {
    throw createError("دسترسی مجاز نیست", 403, "FORBIDDEN");
  }

  if (actorEmployeeId === assignment.evaluateeEmployeeId) {
    return { actorEmployeeId, role: "evaluatee" };
  }

  if (actorEmployeeId === assignment.evaluatorEmployeeId) {
    return { actorEmployeeId, role: "evaluator" };
  }

  throw createError("دسترسی مجاز نیست", 403, "FORBIDDEN");
};

/** Only the party who must submit the final form (evaluatee TOP_DOWN, else evaluator). */
export const assertCanReadFinalForm = async (
  tx,
  userId,
  companyId,
  assignment,
) => {
  const requiredParty = getFinalFormSubmitterRole(assignment.relationship);

  try {
    await assertCompanyAdmin(tx, userId, companyId);
    return { role: "admin", requiredParty };
  } catch {
    // party check
  }

  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (!actorEmployeeId) {
    throw createError("دسترسی مجاز نیست", 403, "FORBIDDEN");
  }

  if (assignment.evaluatorExternalContactId && !assignment.evaluatorEmployeeId) {
    throw createError(
      "فرم نهایی ارزیاب خارجی فقط از طریق لینک دعوت در دسترس است",
      403,
      "EXTERNAL_ACCESS_REQUIRED",
    );
  }

  if (requiredParty === "EVALUATEE") {
    if (actorEmployeeId === assignment.evaluateeEmployeeId) {
      return { actorEmployeeId, role: "evaluatee", requiredParty };
    }
    throw createError(
      "فرم نهایی TOP_DOWN فقط برای ارزیابی‌شونده است",
      403,
      "EVALUATEE_REQUIRED",
    );
  }

  if (actorEmployeeId === assignment.evaluatorEmployeeId) {
    return { actorEmployeeId, role: "evaluator", requiredParty };
  }
  if (actorEmployeeId === assignment.evaluateeEmployeeId) {
    throw createError(
      "ارزیابی‌شونده به فرم نهایی ارزیاب دسترسی ندارد",
      403,
      "FORBIDDEN",
    );
  }

  throw createError("دسترسی مجاز نیست", 403, "FORBIDDEN");
};