import {
  buildAssignmentCreatedCopy,
  buildAssignmentExpiredParticipantCopy,
  buildGoalsApprovalPendingCopy,
  buildGoalsApprovedByPartyCopy,
  buildPhaseStartedCopy,
} from "./evaluation-notification-copy.service.js";
import {
  buildAssignmentCloseAttribution,
  loadParticipantLabels,
} from "./evaluation-assignment-close-attribution.service.js";
import { createDedupedNotification } from "./evaluation-notification-dedupe.service.js";
import { evaluationNotificationDedupeKey } from "./evaluation-notification-keys.js";
import {
  EVALUATION_NOTIFICATION_TYPES,
  EVALUATION_ROLE_FA,
} from "./evaluation-notification-types.js";
import { formatEmployeeDisplayName } from "./evaluation-assignment-ai-conversation.service.js";
import { notifyCompanyAdmins } from "./evaluation-admin-notify.service.js";

/** @deprecated Prefer createDedupedNotification with an explicit dedupeKey. */
export const createEvaluationNotification = async (tx, params) => {
  const { userId, dedupeKey } = params;
  if (!userId || !dedupeKey) {
    return false;
  }
  const result = await createDedupedNotification(tx, params);
  return result.created;
};

export const resolveUserIdsByEmployeeIds = async (
  tx,
  companyId,
  employeeIds,
) => {
  const unique = [...new Set((employeeIds ?? []).filter(Boolean))];
  if (unique.length === 0) {
    return new Map();
  }

  const rows = await tx.employee.findMany({
    where: { companyId, id: { in: unique } },
    select: {
      id: true,
      person: { select: { user: { select: { id: true } } } },
    },
  });

  const map = new Map();
  for (const row of rows) {
    const userId = row.person?.user?.id ?? null;
    if (userId) {
      map.set(row.id, userId);
    }
  }
  return map;
};

const loadEvaluateeDisplayName = async (tx, companyId, evaluateeEmployeeId) => {
  if (!evaluateeEmployeeId) {
    return null;
  }
  const employee = await tx.employee.findFirst({
    where: { id: evaluateeEmployeeId, companyId },
    select: {
      id: true,
      person: { select: { firstName: true, lastName: true } },
    },
  });
  return formatEmployeeDisplayName(employee);
};

/**
 * After cycle activation: one notification per participant per assignment (role in body).
 */
export const notifyParticipantsForActivatedCycle = async (
  tx,
  { companyId, cycle, assignments },
) => {
  const cycleName = cycle?.name ?? "دوره مدیریت عملکرد";
  const userMap = await resolveUserIdsByEmployeeIds(
    tx,
    companyId,
    assignments.flatMap((row) => [
      row.evaluateeEmployeeId,
      row.evaluatorEmployeeId,
    ]),
  );

  let sent = 0;
  for (const row of assignments) {
    const evaluateeUserId = userMap.get(row.evaluateeEmployeeId);
    if (evaluateeUserId) {
      const result = await createDedupedNotification(tx, {
        companyId,
        userId: evaluateeUserId,
        dedupeKey: evaluationNotificationDedupeKey.cycleActivated(
          row.id,
          "EVALUATEE",
        ),
        title: `شروع دوره مدیریت عملکرد «${cycleName}»`,
        body: `شما در دوره «${cycleName}» با نقش ${EVALUATION_ROLE_FA.EVALUATEE} ثبت شده‌اید. از کارتابل مشارکت وارد تخصیص خود شوید و مراحل را دنبال کنید.`,
        notificationType: EVALUATION_NOTIFICATION_TYPES.CYCLE_ACTIVATED,
        referenceType: "EVALUATION_ASSIGNMENT",
        referenceId: row.id,
      });
      if (result.created) {
        sent += 1;
      }
    }

    const evaluatorUserId = row.evaluatorEmployeeId
      ? userMap.get(row.evaluatorEmployeeId)
      : null;
    if (evaluatorUserId) {
      const result = await createDedupedNotification(tx, {
        companyId,
        userId: evaluatorUserId,
        dedupeKey: evaluationNotificationDedupeKey.cycleActivated(
          row.id,
          "EVALUATOR",
        ),
        title: `شروع دوره مدیریت عملکرد «${cycleName}»`,
        body: `شما در دوره «${cycleName}» با نقش ${EVALUATION_ROLE_FA.EVALUATOR} ثبت شده‌اید. از کارتابل مشارکت تخصیص‌های مربوط را ببینید.`,
        notificationType: EVALUATION_NOTIFICATION_TYPES.CYCLE_ACTIVATED,
        referenceType: "EVALUATION_ASSIGNMENT",
        referenceId: row.id,
      });
      if (result.created) {
        sent += 1;
      }
    }
  }

  return sent;
};

/**
 * Successful assignment completion (e.g. final form submitted).
 */
export const notifyParticipantsForAssignmentCompleted = async (
  tx,
  {
    companyId,
    assignmentId,
    cycleName,
    evaluateeEmployeeId,
    evaluatorEmployeeId,
  },
) => {
  const name = cycleName ?? "دوره مدیریت عملکرد";
  const userMap = await resolveUserIdsByEmployeeIds(tx, companyId, [
    evaluateeEmployeeId,
    evaluatorEmployeeId,
  ]);
  const evaluateeLabel = await loadEvaluateeDisplayName(
    tx,
    companyId,
    evaluateeEmployeeId,
  );

  let sent = 0;
  const evaluateeUserId = userMap.get(evaluateeEmployeeId);
  if (evaluateeUserId) {
    const result = await createDedupedNotification(tx, {
      companyId,
      userId: evaluateeUserId,
      dedupeKey: evaluationNotificationDedupeKey.assignmentCompleted(
        assignmentId,
        "EVALUATEE",
      ),
      title: "پایان فرآیند ارزیابی",
      body: `فرآیند ارزیابی شما در دوره «${name}» به پایان رسید. اگر تحلیل هوش مصنوعی موفق باشد، نتیجه در کارتابل مشارکت نمایش داده می‌شود.`,
      notificationType: EVALUATION_NOTIFICATION_TYPES.ASSIGNMENT_COMPLETED,
      referenceType: "EVALUATION_ASSIGNMENT",
      referenceId: assignmentId,
    });
    if (result.created) {
      sent += 1;
    }
  }

  const evaluatorUserId = evaluatorEmployeeId
    ? userMap.get(evaluatorEmployeeId)
    : null;
  if (evaluatorUserId) {
    const about = evaluateeLabel
      ? `ارزیابی «${evaluateeLabel}»`
      : "ارزیابی اختصاص‌یافته";
    const result = await createDedupedNotification(tx, {
      companyId,
      userId: evaluatorUserId,
      dedupeKey: evaluationNotificationDedupeKey.assignmentCompleted(
        assignmentId,
        "EVALUATOR",
      ),
      title: "تکمیل ارزیابی",
      body: `${about} در دوره «${name}» تکمیل شد. تحلیل هوش مصنوعی در صورت موفقیت برای ارزیابی‌شونده ثبت می‌شود.`,
      notificationType: EVALUATION_NOTIFICATION_TYPES.ASSIGNMENT_COMPLETED,
      referenceType: "EVALUATION_ASSIGNMENT",
      referenceId: assignmentId,
    });
    if (result.created) {
      sent += 1;
    }
  }

  return sent;
};

export const notifyEvaluateeForGoalsSubmittedForAgreement = async (
  tx,
  {
    companyId,
    assignmentId,
    cycleName,
    evaluateeEmployeeId,
    evaluatorEmployeeId,
    submitBatch,
  },
) => {
  const employeeIds = [evaluateeEmployeeId, evaluatorEmployeeId].filter(Boolean);
  const rows = await tx.employee.findMany({
    where: { companyId, id: { in: employeeIds } },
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

  const evaluateeRow = rows.find((row) => row.id === evaluateeEmployeeId);
  const evaluateeUserId = evaluateeRow?.person?.user?.id ?? null;
  if (!evaluateeUserId) {
    return 0;
  }

  const evaluatorRow = evaluatorEmployeeId
    ? rows.find((row) => row.id === evaluatorEmployeeId)
    : null;
  const evaluatorLabel = formatEmployeeDisplayName(evaluatorRow);
  const evaluateeLabel = formatEmployeeDisplayName(evaluateeRow);
  const copy = buildGoalsApprovalPendingCopy({
    cycleLabel: cycleName,
    evaluateeLabel,
    senderRole: "EVALUATOR",
    senderLabel: evaluatorLabel,
    recipientRole: "EVALUATEE",
  });

  const batch = submitBatch ?? "unknown";
  const result = await createDedupedNotification(tx, {
    companyId,
    userId: evaluateeUserId,
    dedupeKey: evaluationNotificationDedupeKey.goalsSubmittedForAgreement(
      assignmentId,
      batch,
    ),
    title: copy.title,
    body: copy.body,
    notificationType:
      EVALUATION_NOTIFICATION_TYPES.GOALS_SUBMITTED_FOR_AGREEMENT,
    referenceType: "EVALUATION_ASSIGNMENT",
    referenceId: assignmentId,
  });
  return result.created ? 1 : 0;
};

/** Evaluatee may approve after evaluator + company admin (deduped per submit batch). */
export const notifyEvaluateeGoalsReadyForFinalApproval = async (
  tx,
  {
    companyId,
    assignmentId,
    evaluateeEmployeeId,
    cycleName,
    submitBatch,
  },
) => {
  const userMap = await resolveUserIdsByEmployeeIds(tx, companyId, [
    evaluateeEmployeeId,
  ]);
  const userId = userMap.get(evaluateeEmployeeId);
  if (!userId) {
    return 0;
  }
  const batch = submitBatch ?? "unknown";
  const name = cycleName ?? "دوره مدیریت عملکرد";
  const result = await createDedupedNotification(tx, {
    companyId,
    userId,
    dedupeKey: evaluationNotificationDedupeKey.goalsEvaluateeFinalApprovalPending(
      assignmentId,
      batch,
    ),
    title: "اهداف آمادهٔ تأیید نهایی شما",
    body: `ارزیاب و مدیر شرکت اهداف عملکردی شما در دوره «${name}» را تأیید کردند. لطفاً اهداف را بررسی و تأیید کنید.`,
    notificationType: EVALUATION_NOTIFICATION_TYPES.GOALS_APPROVAL_PENDING,
    referenceType: "EVALUATION_ASSIGNMENT",
    referenceId: assignmentId,
  });
  return result.created ? 1 : 0;
};

export const notifyEvaluateeForPublishedResult = async (
  tx,
  {
    companyId,
    assignmentId,
    cycleName,
    evaluateeEmployeeId,
  },
) => {
  const userMap = await resolveUserIdsByEmployeeIds(tx, companyId, [
    evaluateeEmployeeId,
  ]);
  const userId = userMap.get(evaluateeEmployeeId);
  if (!userId) {
    return 0;
  }

  const name = cycleName ?? "دوره مدیریت عملکرد";
  const result = await createDedupedNotification(tx, {
    companyId,
    userId,
    dedupeKey: evaluationNotificationDedupeKey.resultPublished(
      assignmentId,
      userId,
    ),
    title: "نتیجه ارزیابی منتشر شد",
    body: `نتیجه نهایی ارزیابی شما در دوره «${name}» منتشر شد و در کارتابل مشارکت قابل مشاهده است.`,
    notificationType: EVALUATION_NOTIFICATION_TYPES.RESULT_PUBLISHED,
    referenceType: "EVALUATION_ASSIGNMENT",
    referenceId: assignmentId,
  });
  return result.created ? 1 : 0;
};

export const notifyParticipantsForAssignmentExpired = async (
  tx,
  {
    companyId,
    assignment,
    cycleName,
    closeReason,
    closeReasonDetail,
  },
) => {
  const { evaluateeLabel, evaluatorLabel } = await loadParticipantLabels(
    tx,
    companyId,
    assignment,
  );
  const attribution = buildAssignmentCloseAttribution({
    assignment,
    closeReason,
    evaluateeLabel,
    evaluatorLabel,
  });
  const cycleLabel = cycleName ?? assignment?.cycle?.name ?? null;
  const userMap = await resolveUserIdsByEmployeeIds(tx, companyId, [
    assignment.evaluateeEmployeeId,
    assignment.evaluatorEmployeeId,
  ]);

  let sent = 0;
  const pairs = [
    [assignment.evaluateeEmployeeId, "EVALUATEE"],
    [assignment.evaluatorEmployeeId, "EVALUATOR"],
  ];

  for (const [employeeId, role] of pairs) {
    if (!employeeId) {
      continue;
    }
    const userId = userMap.get(employeeId);
    if (!userId) {
      continue;
    }
    const copy = buildAssignmentExpiredParticipantCopy({
      cycleLabel,
      role,
      closeReason,
      closeReasonDetail,
      responsiblePartyLine: attribution.responsiblePartyLine,
      detailLine: attribution.detailLine,
    });
    const result = await createDedupedNotification(tx, {
      companyId,
      userId,
      dedupeKey: evaluationNotificationDedupeKey.assignmentExpired(
        assignment.id,
        userId,
        closeReason,
      ),
      title: copy.title,
      body: copy.body,
      notificationType: EVALUATION_NOTIFICATION_TYPES.ASSIGNMENT_EXPIRED,
      referenceType: "EVALUATION_ASSIGNMENT",
      referenceId: assignment.id,
    });
    if (result.created) {
      sent += 1;
    }
  }

  return sent;
};

const loadAssignmentNotificationContext = async (
  tx,
  companyId,
  assignmentId,
) =>
  tx.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    include: {
      cycle: {
        select: {
          id: true,
          name: true,
          status: true,
        },
      },
    },
  });

export const notifyAssignmentCreatedIfActiveCycle = async (
  tx,
  { companyId, assignment, cycle },
) => {
  const activeCycle = cycle ?? assignment?.cycle;
  if (activeCycle?.status !== "ACTIVE") {
    return 0;
  }

  const rows = await tx.employee.findMany({
    where: {
      companyId,
      id: {
        in: [assignment.evaluateeEmployeeId, assignment.evaluatorEmployeeId].filter(
          Boolean,
        ),
      },
    },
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
  const byId = new Map(rows.map((row) => [row.id, row]));
  const evaluateeLabel = formatEmployeeDisplayName(
    byId.get(assignment.evaluateeEmployeeId),
  );
  const evaluatorLabel = formatEmployeeDisplayName(
    byId.get(assignment.evaluatorEmployeeId),
  );

  let sent = 0;
  for (const role of ["EVALUATEE", "EVALUATOR"]) {
    const employeeId =
      role === "EVALUATEE"
        ? assignment.evaluateeEmployeeId
        : assignment.evaluatorEmployeeId;
    const userId = byId.get(employeeId)?.person?.user?.id ?? null;
    if (!userId) {
      continue;
    }
    const copy = buildAssignmentCreatedCopy({
      cycleLabel: activeCycle.name,
      role,
      evaluateeLabel,
      evaluatorLabel,
    });
    const result = await createDedupedNotification(tx, {
      companyId,
      userId,
      dedupeKey: evaluationNotificationDedupeKey.assignmentCreated(
        assignment.id,
        role,
      ),
      title: copy.title,
      body: copy.body,
      notificationType: EVALUATION_NOTIFICATION_TYPES.ASSIGNMENT_CREATED,
      referenceType: "EVALUATION_ASSIGNMENT",
      referenceId: assignment.id,
    });
    if (result.created) {
      sent += 1;
    }
  }
  return sent;
};

export const notifyParticipantsForPhaseStarted = async (
  tx,
  { companyId, assignmentId, phase },
) => {
  const assignment = await loadAssignmentNotificationContext(
    tx,
    companyId,
    assignmentId,
  );
  if (!assignment) {
    return 0;
  }

  const employees = await tx.employee.findMany({
    where: {
      companyId,
      id: {
        in: [assignment.evaluateeEmployeeId, assignment.evaluatorEmployeeId].filter(
          Boolean,
        ),
      },
    },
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
  const evaluateeLabel = formatEmployeeDisplayName(
    employees.find((row) => row.id === assignment.evaluateeEmployeeId),
  );

  const type =
    phase === "DURING"
      ? EVALUATION_NOTIFICATION_TYPES.DURING_PHASE_STARTED
      : EVALUATION_NOTIFICATION_TYPES.FINAL_PHASE_STARTED;

  let sent = 0;
  for (const role of ["EVALUATEE", "EVALUATOR"]) {
    const employeeId =
      role === "EVALUATEE"
        ? assignment.evaluateeEmployeeId
        : assignment.evaluatorEmployeeId;
    const row = employees.find((item) => item.id === employeeId);
    const userId = row?.person?.user?.id ?? null;
    if (!userId) {
      continue;
    }
    const copy = buildPhaseStartedCopy({
      phase,
      cycleLabel: assignment.cycle?.name,
      role,
      relationship: assignment.relationship,
      evaluateeLabel,
    });
    const dedupeKey =
      phase === "DURING"
        ? evaluationNotificationDedupeKey.duringPhaseStarted(assignment.id, role)
        : evaluationNotificationDedupeKey.finalPhaseStarted(assignment.id, role);
    const result = await createDedupedNotification(tx, {
      companyId,
      userId,
      dedupeKey,
      title: copy.title,
      body: copy.body,
      notificationType: type,
      referenceType: "EVALUATION_ASSIGNMENT",
      referenceId: assignment.id,
    });
    if (result.created) {
      sent += 1;
    }
  }
  return sent;
};

export const notifyGoalsApprovalPending = async (
  tx,
  {
    companyId,
    assignmentId,
    recipientRole,
    senderRole,
    senderEmployeeId,
    submitBatch,
  },
) => {
  const assignment = await loadAssignmentNotificationContext(
    tx,
    companyId,
    assignmentId,
  );
  if (!assignment) {
    return 0;
  }
  const recipientEmployeeId =
    recipientRole === "EVALUATEE"
      ? assignment.evaluateeEmployeeId
      : assignment.evaluatorEmployeeId;
  const rows = await tx.employee.findMany({
    where: {
      companyId,
      id: [recipientEmployeeId, senderEmployeeId].filter(Boolean),
    },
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
  const recipientUserId =
    rows.find((row) => row.id === recipientEmployeeId)?.person?.user?.id ?? null;
  if (!recipientUserId) {
    return 0;
  }
  const senderLabel = formatEmployeeDisplayName(
    rows.find((row) => row.id === senderEmployeeId),
  );
  const evaluateeLabel = formatEmployeeDisplayName(
    rows.find((row) => row.id === assignment.evaluateeEmployeeId),
  );
  const copy = buildGoalsApprovalPendingCopy({
    cycleLabel: assignment.cycle?.name,
    evaluateeLabel,
    senderRole,
    senderLabel,
    recipientRole,
  });
  const batch = submitBatch ?? assignment.goalsSubmittedForAgreementAt?.toISOString?.() ?? "unknown";
  const result = await createDedupedNotification(tx, {
    companyId,
    userId: recipientUserId,
    dedupeKey: evaluationNotificationDedupeKey.goalsApprovalPending(
      assignmentId,
      recipientRole,
      batch,
    ),
    title: copy.title,
    body: copy.body,
    notificationType: EVALUATION_NOTIFICATION_TYPES.GOALS_APPROVAL_PENDING,
    referenceType: "EVALUATION_ASSIGNMENT",
    referenceId: assignmentId,
  });
  return result.created ? 1 : 0;
};

export const notifyGoalsApprovedByParty = async (
  tx,
  {
    companyId,
    assignmentId,
    approverRole,
    approverEmployeeId,
    submitBatch,
    locked = false,
  },
) => {
  const assignment = await loadAssignmentNotificationContext(
    tx,
    companyId,
    assignmentId,
  );
  if (!assignment) {
    return 0;
  }
  const recipientRole = approverRole === "EVALUATEE" ? "EVALUATOR" : "EVALUATEE";
  const recipientEmployeeId =
    recipientRole === "EVALUATEE"
      ? assignment.evaluateeEmployeeId
      : assignment.evaluatorEmployeeId;

  const rows = await tx.employee.findMany({
    where: {
      companyId,
      id: [recipientEmployeeId, approverEmployeeId, assignment.evaluateeEmployeeId].filter(
        Boolean,
      ),
    },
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
  const recipientUserId =
    rows.find((row) => row.id === recipientEmployeeId)?.person?.user?.id ?? null;
  if (!recipientUserId) {
    return 0;
  }
  const approverLabel = formatEmployeeDisplayName(
    rows.find((row) => row.id === approverEmployeeId),
  );
  const evaluateeLabel = formatEmployeeDisplayName(
    rows.find((row) => row.id === assignment.evaluateeEmployeeId),
  );
  const copy = buildGoalsApprovedByPartyCopy({
    cycleLabel: assignment.cycle?.name,
    evaluateeLabel,
    approverRole,
    approverLabel,
    recipientRole,
    locked,
  });
  const batch =
    submitBatch ??
    assignment.goalsSubmittedForAgreementAt?.toISOString?.() ??
    "unknown";
  const result = await createDedupedNotification(tx, {
    companyId,
    userId: recipientUserId,
    dedupeKey: evaluationNotificationDedupeKey.goalsApprovedByParty(
      assignmentId,
      approverRole,
      batch,
    ),
    title: copy.title,
    body: copy.body,
    notificationType: EVALUATION_NOTIFICATION_TYPES.GOALS_APPROVED,
    referenceType: "EVALUATION_ASSIGNMENT",
    referenceId: assignmentId,
  });
  return result.created ? 1 : 0;
};

export const notifyGoalsFullyLocked = async (
  tx,
  { companyId, assignmentId, actorUserId = null },
) => {
  const assignment = await loadAssignmentNotificationContext(
    tx,
    companyId,
    assignmentId,
  );
  if (!assignment) {
    return 0;
  }
  const { evaluateeLabel } = await loadParticipantLabels(tx, companyId, assignment);
  const userMap = await resolveUserIdsByEmployeeIds(tx, companyId, [
    assignment.evaluateeEmployeeId,
    assignment.evaluatorEmployeeId,
  ]);

  let sent = 0;
  for (const role of ["EVALUATEE", "EVALUATOR"]) {
    const employeeId =
      role === "EVALUATEE"
        ? assignment.evaluateeEmployeeId
        : assignment.evaluatorEmployeeId;
    const userId = userMap.get(employeeId);
    if (!userId) {
      continue;
    }
    const copy = buildGoalsApprovedByPartyCopy({
      cycleLabel: assignment.cycle?.name,
      evaluateeLabel,
      approverRole: "EVALUATOR",
      approverLabel: null,
      recipientRole: role,
      locked: true,
    });
    const result = await createDedupedNotification(tx, {
      companyId,
      userId,
      dedupeKey: evaluationNotificationDedupeKey.goalsFullyLocked(
        assignmentId,
        userId,
      ),
      title: copy.title,
      body: copy.body,
      notificationType: EVALUATION_NOTIFICATION_TYPES.GOALS_APPROVED,
      referenceType: "EVALUATION_ASSIGNMENT",
      referenceId: assignmentId,
    });
    if (result.created) {
      sent += 1;
    }
  }

  const adminBody = `اهداف عملکردی تخصیص «${evaluateeLabel ?? "—"}» در دوره «${assignment.cycle?.name ?? "دوره مدیریت عملکرد"}» پس از تأیید ارزیاب، مدیر شرکت و ارزیابی‌شونده قفل شد.`;
  await notifyCompanyAdmins(tx, {
    companyId,
    title: "قفل اهداف عملکردی در ارزیابی",
    body: adminBody,
    notificationType: EVALUATION_NOTIFICATION_TYPES.GOALS_APPROVED,
    referenceType: "EVALUATION_ASSIGNMENT",
    referenceId: assignmentId,
    dedupeKey: evaluationNotificationDedupeKey.goalsLockedAdmin(assignmentId),
    actorUserId,
  });
  sent += 1;

  return sent;
};