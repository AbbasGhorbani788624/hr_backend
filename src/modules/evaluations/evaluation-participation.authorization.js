import { createError } from "../../errors/error.js";
import { assertCompanyAdmin } from "../../middleware/companyAdmin.js";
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

/** Same window as assignment AI messaging for INITIAL (closesAt on phase row). */
export const isInitialPhaseOpenByClosesAt = (assignment, now = new Date()) => {
  if (assignment.currentPhase !== "INITIAL") {
    return false;
  }
  const initialPhase = assignment.phases?.find((p) => p.phase === "INITIAL");
  if (!initialPhase || initialPhase.status === "CLOSED") {
    return false;
  }
  if (!initialPhase.closesAt) {
    return false;
  }
  const closesAtMs = new Date(initialPhase.closesAt).getTime();
  if (Number.isNaN(closesAtMs)) {
    return false;
  }
  return closesAtMs > now.getTime();
};

/** ACTIVE + INITIAL + now strictly before initialPhase.closesAt */
export const assertInitialPhaseOpenForWritableOperations = (
  assignment,
  now = new Date(),
) => {
  assertAssignmentActiveInitialPhase(assignment);
  if (!isInitialPhaseOpenByClosesAt(assignment, now)) {
    throw createError(
      "مهلت مرحله اولیه به پایان رسیده است",
      409,
      "INITIAL_PHASE_CLOSED",
    );
  }
};

/** @deprecated Use assertInitialPhaseOpenForWritableOperations */
export const assertInitialPhaseOpenForSelfAssessmentWrites =
  assertInitialPhaseOpenForWritableOperations;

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

/** Evaluator of this assignment or COMPANY_ADMIN of the tenant. */
export const assertCanEditAssignmentGoals = async (
  tx,
  userId,
  companyId,
  assignment,
) => {
  try {
    await assertActorIsAssignmentEvaluator(tx, userId, companyId, assignment);
    return { role: "EVALUATOR" };
  } catch {
    // fall through
  }
  await assertCompanyAdmin(tx, userId, companyId);
  return { role: "COMPANY_ADMIN" };
};

export const resolveGoalApprovalActorRole = async (
  tx,
  userId,
  companyId,
  assignment,
) => {
  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (
    actorEmployeeId &&
    actorEmployeeId === assignment.evaluateeEmployeeId
  ) {
    return { role: "EVALUATEE", actorEmployeeId };
  }
  if (
    actorEmployeeId &&
    assignment.evaluatorEmployeeId &&
    actorEmployeeId === assignment.evaluatorEmployeeId
  ) {
    return { role: "EVALUATOR", actorEmployeeId };
  }
  try {
    await assertCompanyAdmin(tx, userId, companyId);
    return { role: "COMPANY_ADMIN", actorEmployeeId };
  } catch {
    throw createError("دسترسی به توافق اهداف مجاز نیست", 403, "FORBIDDEN");
  }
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

/** Read access for evaluator, evaluatee, or company admin (submitter is always internal evaluator). */
export const assertCanReadFinalForm = async (
  tx,
  userId,
  companyId,
  assignment,
) => {
  try {
    await assertCompanyAdmin(tx, userId, companyId);
    return { role: "admin" };
  } catch {
    // party check
  }

  if (assignment.evaluatorExternalContactId && !assignment.evaluatorEmployeeId) {
    throw createError(
      "فرم نهایی ارزیاب خارجی فقط از طریق لینک دعوت در دسترس است",
      403,
      "EXTERNAL_ACCESS_REQUIRED",
    );
  }

  const { actorEmployeeId } = await assertActorIsEvaluateeOrEvaluator(
    tx,
    userId,
    companyId,
    assignment,
  );
  const role =
    actorEmployeeId === assignment.evaluatorEmployeeId
      ? "evaluator"
      : "evaluatee";
  return { actorEmployeeId, role };
};