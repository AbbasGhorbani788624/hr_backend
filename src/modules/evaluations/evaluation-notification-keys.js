/** Reminder offset in days before phase deadline (participant deadline reminders). */
export const EVALUATION_DEADLINE_REMINDER_DAYS_BEFORE = 1;

export const evaluationNotificationDedupeKey = {
  cycleActivated: (assignmentId, role) =>
    `eval:cycle-activated:${assignmentId}:${role}`,
  assignmentCompleted: (assignmentId, role) =>
    `eval:assignment-completed:${assignmentId}:${role}`,
  resultPublished: (assignmentId, userId) =>
    `eval:result-published:${assignmentId}:${userId}`,
  goalsSubmittedForAgreement: (assignmentId, submitBatch) =>
    `eval:goals-submitted:${assignmentId}:${submitBatch}`,
  goalsAdminPendingOnSubmit: (assignmentId, submitBatch) =>
    `eval:goals-admin-pending:${assignmentId}:${submitBatch}`,
  goalsLockedAdmin: (assignmentId) => `eval:goals-locked-admin:${assignmentId}`,
  adminGoalsApprovalAggregate: (companyId) =>
    `eval:admin-goals-aggregate:${companyId}`,
  assignmentCreated: (assignmentId, role) =>
    `eval:assignment-created:${assignmentId}:${role}`,
  duringPhaseStarted: (assignmentId, role) =>
    `eval:phase-during-started:${assignmentId}:${role}`,
  finalPhaseStarted: (assignmentId, role) =>
    `eval:phase-final-started:${assignmentId}:${role}`,
  goalsApprovalPending: (assignmentId, recipientRole, submitBatch) =>
    `eval:goals-pending:${assignmentId}:${recipientRole}:${submitBatch}`,
  goalsApprovedByParty: (assignmentId, approverRole, submitBatch) =>
    `eval:goals-approved-by:${assignmentId}:${approverRole}:${submitBatch}`,
  goalsFullyLocked: (assignmentId, userId) =>
    `eval:goals-locked:${assignmentId}:${userId}`,
  goalsEvaluateeFinalApprovalPending: (assignmentId, submitBatch) =>
    `eval:goals-evaluatee-final:${assignmentId}:${submitBatch}`,
  goalsAdminPendingAfterEvaluator: (assignmentId, submitBatch) =>
    `eval:goals-admin-after-evaluator:${assignmentId}:${submitBatch}`,
  goalsAdminApprovalReminder: (assignmentId, daysBefore, deadlineDayIso) =>
    `eval:goals-admin-reminder:${assignmentId}:${daysBefore}:${deadlineDayIso}`,
  deadlineReminder: (
    assignmentId,
    phase,
    deadlineDayIso,
    userId,
    daysBefore = EVALUATION_DEADLINE_REMINDER_DAYS_BEFORE,
  ) =>
    `eval:deadline-reminder:${assignmentId}:${phase}:${daysBefore}d:${deadlineDayIso}:${userId}`,
  assignmentExpired: (assignmentId, userId, closeReason) =>
    `eval:assignment-expired:${assignmentId}:${userId}:${closeReason}`,
};