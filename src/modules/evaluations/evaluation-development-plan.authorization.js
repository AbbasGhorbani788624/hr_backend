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

/** Evaluatee, evaluator, or company admin — read published result required. */
export const assertCanReadDevelopmentPlan = async (
  tx,
  userId,
  companyId,
  assignment,
) => {
  try {
    await assertCompanyAdmin(tx, userId, companyId);
    return { role: "admin", canWrite: false };
  } catch {
    // party check
  }

  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (
    actorEmployeeId &&
    actorEmployeeId === assignment.evaluatorEmployeeId
  ) {
    return { role: "evaluator", canWrite: false, actorEmployeeId };
  }

  if (
    actorEmployeeId &&
    actorEmployeeId === assignment.evaluateeEmployeeId
  ) {
    return { role: "evaluatee", canWrite: true, actorEmployeeId };
  }

  throw createError(
    "دسترسی به برنامه توسعه این تخصیص مجاز نیست",
    403,
    "FORBIDDEN",
  );
};

export const assertCanMutateDevelopmentPlanAsEvaluatee = async (
  tx,
  userId,
  companyId,
  assignment,
) => {
  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (
    !actorEmployeeId ||
    actorEmployeeId !== assignment.evaluateeEmployeeId
  ) {
    throw createError(
      "فقط ارزیابی‌شونده می‌تواند برنامه توسعه را ویرایش کند",
      403,
      "EVALUATEE_REQUIRED",
    );
  }
  return { actorEmployeeId };
};