import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { ensurePersonPerformanceSection } from "../person-profile/person-performance-section.util.js";

export const EVALUATION_GOAL_PROFILE_MARKER_PREFIX = "hr:evaluation-goal:";

export const evaluationGoalProfileMarker = (goalId) =>
  `[${EVALUATION_GOAL_PROFILE_MARKER_PREFIX}${goalId}]`;

const formatRatingScaleForDescription = (ratingScale) => {
  if (!ratingScale || typeof ratingScale !== "object") {
    return null;
  }
  const levels = ratingScale.levels;
  if (!Array.isArray(levels) || levels.length === 0) {
    return null;
  }
  const lines = levels
    .map((level) => {
      const score = level?.score ?? level?.value;
      const label = level?.label ?? "";
      const desc = level?.description ?? "";
      if (score == null && !label) {
        return null;
      }
      const head = score != null ? `${score} — ${label}`.trim() : label;
      return desc ? `${head}: ${desc}` : head;
    })
    .filter(Boolean);
  if (!lines.length) {
    return null;
  }
  return `مقیاس ارزیابی:\n${lines.join("\n")}`;
};

export const buildProfilePerformanceDescriptionFromGoal = (goal) => {
  const scaleText = formatRatingScaleForDescription(goal.ratingScale);
  const marker = evaluationGoalProfileMarker(goal.id);
  if (scaleText) {
    return `${scaleText}\n\n${marker}`;
  }
  return marker;
};

/**
 * When evaluation goals are LOCKED (both parties approved), mirror them into
 * the evaluatee's PERSON / PERFORMANCE profile entries.
 */
export const syncLockedEvaluationGoalsToEvaluateeProfile = async (
  tx,
  { companyId, assignmentId, userId },
) => {
  const assignment = await tx.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    include: {
      cycle: {
        select: {
          id: true,
          name: true,
          startDate: true,
          endDate: true,
        },
      },
    },
  });
  if (!assignment?.evaluateeEmployeeId) {
    return { synced: 0, skipped: true, reason: "NO_EVALUATEE" };
  }

  const goals = await tx.evaluationGoal.findMany({
    where: { companyId, assignmentId, status: "LOCKED" },
    orderBy: { sortOrder: "asc" },
  });
  if (!goals.length) {
    return { synced: 0, skipped: true, reason: "NO_LOCKED_GOALS" };
  }

  const employeeId = assignment.evaluateeEmployeeId;
  const section = await ensurePersonPerformanceSection(tx, {
    companyId,
    employeeId,
  });

  const periodStart = assignment.cycle?.startDate ?? null;
  const periodEnd = assignment.cycle?.endDate ?? null;
  let synced = 0;

  for (const goal of goals) {
    const marker = evaluationGoalProfileMarker(goal.id);
    const existing = await tx.profilePerformanceEntry.findFirst({
      where: {
        sectionId: section.id,
        companyId,
        employeeId,
        description: { contains: marker },
      },
    });

    const cycleLabel = assignment.cycle?.name?.trim() ?? "";
    const goalTitle = goal.title.trim();
    const data = {
      title: cycleLabel
        ? `${goalTitle} — دورهٔ ارزیابی: ${cycleLabel}`
        : goalTitle,
      expectedResult: goal.successCriteria,
      actualResult: null,
      selfScore: null,
      periodStart,
      periodEnd,
      description: buildProfilePerformanceDescriptionFromGoal(goal),
    };

    if (existing) {
      await tx.profilePerformanceEntry.update({
        where: { id: existing.id },
        data,
      });
    } else {
      await tx.profilePerformanceEntry.create({
        data: {
          ...data,
          sectionId: section.id,
          companyId,
          employeeId,
        },
      });
    }
    synced += 1;
  }

  if (synced > 0) {
    const cycleLabel = assignment.cycle?.name ?? "";
    const sectionRow = await tx.profileSection.findUnique({
      where: { id: section.id },
      select: { description: true },
    });
    if (!sectionRow?.description?.trim()) {
      await tx.profileSection.update({
        where: { id: section.id },
        data: {
          description: cycleLabel
            ? `اهداف عملکردی توافق‌شده — دوره مدیریت عملکرد: ${cycleLabel}`
            : "اهداف عملکردی توافق‌شده در ارزیابی ۳۶۰",
        },
      });
    }

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_GOALS_SYNCED_TO_PROFILE",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: {
        evaluateeEmployeeId: employeeId,
        goalCount: synced,
        profileSectionId: section.id,
      },
    });
  }

  return { synced, skipped: false };
};