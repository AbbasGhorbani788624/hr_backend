import { EVALUATION_NOTIFICATION_TYPES } from "./evaluation-notification-types.js";
import { evaluationNotificationDedupeKey } from "./evaluation-notification-keys.js";
import { notifyCompanyAdmins } from "./evaluation-admin-notify.service.js";
import { syncAdminGoalsApprovalAggregatedNotifications } from "./evaluation-admin-goals-aggregated-notify.service.js";
import { formatEmployeeDisplayName } from "./evaluation-assignment-ai-conversation.service.js";
import {
  addCalendarDaysIso,
  calendarTodayInZone,
  dateTimeBoundsForCalendarSpan,
  daysBeforeDeadline,
  DEFAULT_REMINDER_TZ,
  isoDateInTimeZone,
} from "./evaluation-reminder-calendar.js";

const DEFAULT_TZ = DEFAULT_REMINDER_TZ;
/** Days before initial phase end to remind company admins (inclusive of deadline day). */
const ADMIN_GOAL_APPROVAL_REMINDER_DAYS = [3, 1, 0];

const reminderDaysBeforeForDeadline = (now, deadline, timeZone = DEFAULT_TZ) => {
  const diff = daysBeforeDeadline(now, deadline, timeZone);
  if (diff == null || diff < 0) {
    return null;
  }
  if (!ADMIN_GOAL_APPROVAL_REMINDER_DAYS.includes(diff)) {
    return null;
  }
  return diff;
};

const buildAdminGoalsReminderBody = ({
  cycleName,
  evaluateeLabel,
  daysBefore,
  deadlineDay,
}) => {
  const who = evaluateeLabel ? `ارزیابی «${evaluateeLabel}»` : "یک تخصیص ارزیابی";
  if (daysBefore === 0) {
    return `امروز آخرین روز مهلت مرحله آغاز دوره «${cycleName}» است. ارزیاب اهداف ${who} را تأیید کرده است؛ اگر تا پایان امروز تأیید مدیر شرکت انجام نشود، این ارزیابی بسته می‌شود و به ارزیابی‌شونده اطلاع داده می‌شود.`;
  }
  return `${daysBefore} روز تا پایان مهلت مرحله آغاز دوره «${cycleName}» برای ${who} باقی مانده است (مهلت: ${deadlineDay}). ارزیاب اهداف را تأیید کرده؛ لطفاً بازبینی و «اهداف عملکردی مورد تأیید است» را ثبت کنید تا ارزیابی بسته نشود.`;
};

/**
 * Remind company admins to approve performance goals before INITIAL phase ends.
 * Applies when goals are in agreement and evaluator approved but admin has not.
 */
export const processAdminGoalsApprovalReminders = async (
  prisma,
  { companyId, now = new Date(), timeZone = DEFAULT_TZ },
) => {
  const today = calendarTodayInZone(now, timeZone);
  const maxDeadlineDay = addCalendarDaysIso(today, Math.max(...ADMIN_GOAL_APPROVAL_REMINDER_DAYS));
  const { gte, lt } = dateTimeBoundsForCalendarSpan(today, maxDeadlineDay);

  const assignments = await prisma.evaluationAssignment.findMany({
    where: {
      companyId,
      status: "ACTIVE",
      currentPhase: "INITIAL",
      goalsSubmittedForAgreementAt: { not: null },
      evaluatorGoalsApprovedAt: { not: null },
      companyAdminGoalsApprovedAt: null,
      cycle: {
        status: "ACTIVE",
        initialEndsAt: { gte, lt },
      },
    },
    include: {
      cycle: {
        select: { id: true, name: true, initialEndsAt: true },
      },
    },
  });

  let sent = 0;
  let deduplicatedCount = 0;
  let notificationsAttempted = 0;
  let examinedAssignments = 0;

  for (const assignment of assignments) {
    const deadline = assignment.cycle?.initialEndsAt;
    if (!deadline) {
      continue;
    }
    const daysBefore = reminderDaysBeforeForDeadline(now, deadline, timeZone);
    if (daysBefore == null) {
      continue;
    }
    if (new Date(deadline) < now) {
      continue;
    }

    const pendingGoals = await prisma.evaluationGoal.count({
      where: {
        companyId,
        assignmentId: assignment.id,
        status: "PENDING_AGREEMENT",
      },
    });
    if (pendingGoals === 0) {
      continue;
    }

    examinedAssignments += 1;

    let evaluateeLabel = null;
    if (assignment.evaluateeEmployeeId) {
      const employee = await prisma.employee.findFirst({
        where: { companyId, id: assignment.evaluateeEmployeeId },
        select: {
          person: { select: { firstName: true, lastName: true } },
        },
      });
      evaluateeLabel = formatEmployeeDisplayName(employee);
    }

    const deadlineDay = isoDateInTimeZone(deadline, timeZone);
    const cycleName = assignment.cycle?.name ?? "دوره مدیریت عملکرد";
    const title =
      daysBefore === 0
        ? "یادآوری فوری: تأیید اهداف عملکردی (امروز)"
        : `یادآوری تأیید اهداف عملکردی (${daysBefore} روز مانده)`;
    const body = buildAdminGoalsReminderBody({
      cycleName,
      evaluateeLabel,
      daysBefore,
      deadlineDay,
    });

    notificationsAttempted += 1;
    const notifyResult = await notifyCompanyAdmins(prisma, {
      companyId,
      title,
      body,
      notificationType: EVALUATION_NOTIFICATION_TYPES.GOALS_APPROVAL_PENDING,
      referenceType: "EVALUATION_ASSIGNMENT",
      referenceId: assignment.id,
      dedupeKey: evaluationNotificationDedupeKey.goalsAdminApprovalReminder(
        assignment.id,
        daysBefore,
        deadlineDay,
      ),
    });
    sent += notifyResult.sentCount;
    deduplicatedCount += notifyResult.deduplicatedCount;
  }

  await syncAdminGoalsApprovalAggregatedNotifications(prisma, { companyId });

  return {
    sentCount: sent,
    examinedAssignments,
    notificationsAttempted,
    deduplicatedCount,
  };
};