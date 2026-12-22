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

export const assertCanReadEvaluationAnalysis = async (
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

  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (
    actorEmployeeId &&
    actorEmployeeId === assignment.evaluatorEmployeeId
  ) {
    return { role: "evaluator", actorEmployeeId };
  }

  throw createError("دسترسی به تحلیل مجاز نیست", 403, "FORBIDDEN");
};

export const assertCanReadEvaluationResult = async (
  tx,
  userId,
  companyId,
  assignment,
  result,
) => {
  try {
    await assertCompanyAdmin(tx, userId, companyId);
    return { role: "admin", view: "full" };
  } catch {
    // party check
  }

  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (actorEmployeeId && actorEmployeeId === assignment.evaluatorEmployeeId) {
    return { role: "evaluator", view: "full" };
  }

  if (actorEmployeeId && actorEmployeeId === assignment.evaluateeEmployeeId) {
    if (!result || result.status !== "PUBLISHED") {
      return { role: "evaluatee", view: "pending" };
    }
    return { role: "evaluatee", view: "published" };
  }

  throw createError("دسترسی به نتیجه مجاز نیست", 403, "FORBIDDEN");
};

export const assertCanPublishEvaluationResult = async (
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

  const actorEmployeeId = await getActorEmployeeId(tx, userId, companyId);
  if (
    assignment &&
    actorEmployeeId &&
    actorEmployeeId === assignment.evaluatorEmployeeId
  ) {
    return { role: "evaluator", actorEmployeeId };
  }

  throw createError(
    "انتشار نتیجه فقط برای ارزیاب این تخصیص یا مدیر شرکت مجاز است",
    403,
    "FORBIDDEN",
  );
};