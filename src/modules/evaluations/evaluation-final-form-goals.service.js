import { createError } from "../../errors/error.js";

const assignmentSourceFromSnapshot = (orgSnapshot) => {
  if (!orgSnapshot || typeof orgSnapshot !== "object") {
    return null;
  }
  const source = /** @type {{ assignmentSource?: string }} */ (orgSnapshot)
    .assignmentSource;
  return typeof source === "string" ? source : null;
};

export const resolveLockedGoalsAssignmentId = async (
  prisma,
  { companyId, assignment },
) => {
  const lockedOnAssignment = await prisma.evaluationGoal.count({
    where: { companyId, assignmentId: assignment.id, status: "LOCKED" },
  });
  if (lockedOnAssignment > 0) {
    return assignment.id;
  }

  const participant = await prisma.evaluationCycleParticipant.findFirst({
    where: {
      companyId,
      cycleId: assignment.cycleId,
      employeeId: assignment.evaluateeEmployeeId,
    },
    select: { primaryGoalAssignmentId: true },
  });
  const primaryId = participant?.primaryGoalAssignmentId;
  if (primaryId) {
    const lockedOnPrimary = await prisma.evaluationGoal.count({
      where: { companyId, assignmentId: primaryId, status: "LOCKED" },
    });
    if (lockedOnPrimary > 0) {
      return primaryId;
    }
  }

  return assignment.id;
};

export const loadLockedGoalsForFinalForm = async (
  prisma,
  { companyId, assignment },
) => {
  const goalsAssignmentId = await resolveLockedGoalsAssignmentId(prisma, {
    companyId,
    assignment,
  });

  const unlocked = await prisma.evaluationGoal.count({
    where: {
      companyId,
      assignmentId: goalsAssignmentId,
      status: { not: "LOCKED" },
    },
  });
  const locked = await prisma.evaluationGoal.findMany({
    where: { companyId, assignmentId: goalsAssignmentId, status: "LOCKED" },
    orderBy: { sortOrder: "asc" },
  });

  if (!locked.length || unlocked > 0) {
    throw createError(
      "همه اهداف عملکردی باید قفل شده باشند",
      409,
      "GOALS_NOT_LOCKED",
    );
  }

  return {
    goals: locked,
    goalsAssignmentId,
    goalsLockSource: assignmentSourceFromSnapshot(assignment.orgSnapshot),
  };
};