import { EVALUATION_NOTIFICATION_TYPES } from "./evaluation-notification-types.js";
import {
  EVALUATION_DEADLINE_REMINDER_DAYS_BEFORE,
  evaluationNotificationDedupeKey,
} from "./evaluation-notification-keys.js";
import { buildDeadlineReminderCopy } from "./evaluation-notification-copy.service.js";
import { createDedupedNotification } from "./evaluation-notification-dedupe.service.js";
import { formatEmployeeDisplayName } from "./evaluation-assignment-ai-conversation.service.js";
import {
  addCalendarDaysIso,
  calendarTodayInZone,
  dateTimeBoundsForCalendarSpan,
  daysBeforeDeadline,
  deadlineMatchesCalendarDay,
  DEFAULT_REMINDER_TZ,
} from "./evaluation-reminder-calendar.js";

const REMINDER_DAYS_BEFORE = EVALUATION_DEADLINE_REMINDER_DAYS_BEFORE;

const PHASE_CYCLE_DEADLINE_FIELD = {
  INITIAL: "initialEndsAt",
  DURING: "duringEndsAt",
  FINAL: "finalEndsAt",
};

const loadAssignmentsInDeadlineWindow = async (
  prisma,
  { companyId, phase, gte, lt },
) => {
  const deadlineField = PHASE_CYCLE_DEADLINE_FIELD[phase];
  return prisma.evaluationAssignment.findMany({
    where: {
      companyId,
      status: "ACTIVE",
      currentPhase: phase,
      cycle: {
        status: "ACTIVE",
        [deadlineField]: { gte, lt },
      },
    },
    include: {
      cycle: {
        select: {
          id: true,
          name: true,
          initialEndsAt: true,
          duringEndsAt: true,
          finalEndsAt: true,
        },
      },
    },
  });
};

const phaseDeadline = (cycle, phase) => {
  if (phase === "INITIAL") {
    return cycle?.initialEndsAt ?? null;
  }
  if (phase === "DURING") {
    return cycle?.duringEndsAt ?? null;
  }
  if (phase === "FINAL") {
    return cycle?.finalEndsAt ?? null;
  }
  return null;
};

const loadEmployees = async (tx, companyId, assignment) => {
  const ids = [
    assignment.evaluateeEmployeeId,
    assignment.evaluatorEmployeeId,
  ].filter(Boolean);
  const rows = await tx.employee.findMany({
    where: { companyId, id: { in: ids } },
    select: {
      id: true,
      person: {
        select: {
          firstName: true,
          lastName: true,
          user: { select: { id: true } },
        },
      },
    },
  });
  return rows;
};

const loadFinalSubmittedAssignmentIds = async (prisma, companyId, assignmentIds) => {
  if (assignmentIds.length === 0) {
    return new Set();
  }
  const rows = await prisma.evaluationFormResponse.findMany({
    where: {
      companyId,
      assignmentId: { in: assignmentIds },
      status: "SUBMITTED",
    },
    select: { assignmentId: true },
  });
  return new Set(rows.map((row) => row.assignmentId));
};

export const processEvaluationDeadlineReminders = async (
  prisma,
  { companyId, now = new Date(), timeZone = DEFAULT_REMINDER_TZ },
) => {
  const today = calendarTodayInZone(now, timeZone);
  const targetDeadlineDay = addCalendarDaysIso(today, REMINDER_DAYS_BEFORE);
  const { gte, lt } = dateTimeBoundsForCalendarSpan(
    targetDeadlineDay,
    targetDeadlineDay,
  );

  let sentCount = 0;
  let deduplicatedCount = 0;
  let notificationsAttempted = 0;
  let examinedAssignments = 0;
  const phases = ["INITIAL", "DURING", "FINAL"];

  for (const phase of phases) {
    const candidates = await loadAssignmentsInDeadlineWindow(prisma, {
      companyId,
      phase,
      gte,
      lt,
    });

    let finalSubmittedIds = new Set();
    if (phase === "FINAL" && candidates.length > 0) {
      finalSubmittedIds = await loadFinalSubmittedAssignmentIds(
        prisma,
        companyId,
        candidates.map((row) => row.id),
      );
    }

    for (const assignment of candidates) {
      const deadline = phaseDeadline(assignment.cycle, phase);
      if (
        !deadline ||
        !deadlineMatchesCalendarDay(deadline, targetDeadlineDay, timeZone) ||
        daysBeforeDeadline(now, deadline, timeZone) !== REMINDER_DAYS_BEFORE
      ) {
        continue;
      }
      if (phase === "FINAL" && finalSubmittedIds.has(assignment.id)) {
        continue;
      }

      examinedAssignments += 1;
      const deadlineDay = targetDeadlineDay;
      const employees = await loadEmployees(prisma, companyId, assignment);
      const evaluateeLabel = formatEmployeeDisplayName(
        employees.find((row) => row.id === assignment.evaluateeEmployeeId),
      );

      for (const role of ["EVALUATEE", "EVALUATOR"]) {
        const employeeId =
          role === "EVALUATEE"
            ? assignment.evaluateeEmployeeId
            : assignment.evaluatorEmployeeId;
        if (!employeeId) {
          continue;
        }
        const row = employees.find((item) => item.id === employeeId);
        const userId = row?.person?.user?.id ?? null;
        if (!userId) {
          continue;
        }

        const copy = buildDeadlineReminderCopy({
          phase,
          cycleLabel: assignment.cycle?.name,
          role,
          evaluateeLabel,
          deadlineLabel: deadlineDay,
          daysBefore: REMINDER_DAYS_BEFORE,
        });

        notificationsAttempted += 1;
        const result = await createDedupedNotification(prisma, {
          companyId,
          userId,
          dedupeKey: evaluationNotificationDedupeKey.deadlineReminder(
            assignment.id,
            phase,
            deadlineDay,
            userId,
            REMINDER_DAYS_BEFORE,
          ),
          title: copy.title,
          body: copy.body,
          notificationType: EVALUATION_NOTIFICATION_TYPES.DEADLINE_REMINDER,
          referenceType: "EVALUATION_ASSIGNMENT",
          referenceId: assignment.id,
        });
        if (result.created) {
          sentCount += 1;
        } else if (result.reason === "DUPLICATE") {
          deduplicatedCount += 1;
        }
      }
    }
  }

  return {
    sentCount,
    examinedAssignments,
    notificationsAttempted,
    deduplicatedCount,
    reminderTargetDeadlineDay: targetDeadlineDay,
  };
};