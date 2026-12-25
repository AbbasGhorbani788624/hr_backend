import { createError } from "../../errors/error.js";
import { createHash } from "node:crypto";

/**
 * Stable fingerprint of locked goal content for a single assignment.
 */
export const computeAssignmentGoalsLockFingerprint = async (tx, {
  companyId,
  assignmentId,
}) => {
  const goals = await tx.evaluationGoal.findMany({
    where: { companyId, assignmentId, status: "LOCKED" },
    orderBy: { sortOrder: "asc" },
    select: { id: true, sortOrder: true, title: true, successCriteria: true },
  });
  const revisions = await tx.evaluationGoalRevision.findMany({
    where: {
      companyId,
      goalId: { in: goals.map((goal) => goal.id) },
    },
    select: { goalId: true, revisionNo: true },
  });
  const maxRevisionByGoal = new Map();
  for (const row of revisions) {
    const prev = maxRevisionByGoal.get(row.goalId) ?? 0;
    if (row.revisionNo > prev) {
      maxRevisionByGoal.set(row.goalId, row.revisionNo);
    }
  }
  const payload = goals.map((goal) => ({
    id: goal.id,
    sortOrder: goal.sortOrder,
    title: goal.title,
    successCriteria: goal.successCriteria,
    revisionNo: maxRevisionByGoal.get(goal.id) ?? 1,
  }));
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
};

/**
 * Locks PENDING_AGREEMENT goals then fingerprints the locked rows (same transaction).
 */
export const lockPendingGoalsAndComputeFingerprint = async (
  tx,
  { companyId, assignmentId },
) => {
  const { count } = await tx.evaluationGoal.updateMany({
    where: { companyId, assignmentId, status: "PENDING_AGREEMENT" },
    data: { status: "LOCKED" },
  });
  if (count === 0) {
    throw createError("هدفی در انتظار قفل نیست", 409, "GOALS_NOT_PENDING");
  }
  const fingerprint = await computeAssignmentGoalsLockFingerprint(tx, {
    companyId,
    assignmentId,
  });
  if (!fingerprint) {
    throw createError(
      "محاسبهٔ اثرانگشت اهداف قفل‌شده انجام نشد",
      500,
      "GOALS_LOCK_FINGERPRINT_FAILED",
    );
  }
  const lockedCount = await tx.evaluationGoal.count({
    where: { companyId, assignmentId, status: "LOCKED" },
  });
  if (lockedCount === 0) {
    throw createError(
      "پس از قفل، هدفی یافت نشد",
      500,
      "GOALS_LOCK_INCONSISTENT",
    );
  }
  return { fingerprint, lockedGoalCount: lockedCount };
};