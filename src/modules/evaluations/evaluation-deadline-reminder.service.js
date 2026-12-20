import { calendarTodayIso } from "../../utils/dates.js";
import { EVALUATION_NOTIFICATION_TYPES } from "./evaluation-notification-types.js";
import { evaluationNotificationDedupeKey } from "./evaluation-notification-keys.js";
import {
  buildDeadlineReminderCopy,
} from "./evaluation-notification-copy.service.js";
import { createDedupedNotification } from "./evaluation-notification-dedupe.service.js";
import { formatEmployeeDisplayName } from "./evaluation-assignment-ai-conversation.service.js";

const DEFAULT_TZ = "Asia/Tehran";
const REMINDER_DAYS_BEFORE = 3;

const isoDateInTimeZone = (date, timeZone = DEFAULT_TZ) => {
  if (!date) {
    return null;
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(date));
};

const calendarDayDiff = (fromIso, toIso) => {
  if (!fromIso || !toIso) {
    return null;
  }
  const from = new Date(`${fromIso}T00:00:00.000Z`);
  const to = new Date(`${toIso}T00:00:00.000Z`);
  return Math.round((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));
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

const isReminderDue = (now, deadline, timeZone = DEFAULT_TZ) => {
  const deadlineDay = isoDateInTimeZone(deadline, timeZone);
  const today = calendarTodayIso(timeZone);
  const diff = calendarDayDiff(today, deadlineDay);
  return diff === REMINDER_DAYS_BEFORE;
};

const phaseNeedsReminder = async (prisma, { companyId, assignment, phase }) => {
  if (assignment.status !== "ACTIVE") {
    return false;
  }
  if (assignment.currentPhase !== phase) {
    return false;
  }
  if (phase === "FINAL") {
    const submitted = await prisma.evaluationFormResponse.findFirst({
      where: { companyId, assignmentId: assignment.id, status: "SUBMITTED" },
      select: { id: true },
    });
    if (submitted) {
      return false;
    }
  }
  return true;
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

export const processEvaluationDeadlineReminders = async (
  prisma,
  { companyId, now = new Date(), timeZone = DEFAULT_TZ },
) => {
  const assignments = await prisma.evaluationAssignment.findMany({
    where: { companyId, status: "ACTIVE" },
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

  let sent = 0;
  const phases = ["INITIAL", "DURING", "FINAL"];

  for (const assignment of assignments) {
    for (const phase of phases) {
      const deadline = phaseDeadline(assignment.cycle, phase);
      if (!deadline || !isReminderDue(now, deadline, timeZone)) {
        continue;
      }
      const needs = await phaseNeedsReminder(prisma, {
        companyId,
        assignment,
        phase,
      });
      if (!needs) {
        continue;
      }

      const deadlineDay = isoDateInTimeZone(deadline, timeZone);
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
        });

        const result = await createDedupedNotification(prisma, {
          companyId,
          userId,
          dedupeKey: evaluationNotificationDedupeKey.deadlineReminder(
            assignment.id,
            phase,
            deadlineDay,
          ),
          title: copy.title,
          body: copy.body,
          notificationType: EVALUATION_NOTIFICATION_TYPES.DEADLINE_REMINDER,
          referenceType: "EVALUATION_ASSIGNMENT",
          referenceId: assignment.id,
        });
        if (result.created) {
          sent += 1;
        }
      }
    }
  }

  return { sentCount: sent };
};