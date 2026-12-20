export const evaluationNotificationDedupeKey = {
  assignmentCreated: (assignmentId, role) =>
    `eval:assignment-created:${assignmentId}:${role}`,
  duringPhaseStarted: (assignmentId, role) =>
    `eval:phase-during-started:${assignmentId}:${role}`,
  finalPhaseStarted: (assignmentId, role) =>
    `eval:phase-final-started:${assignmentId}:${role}`,
  goalsApprovalPending: (assignmentId, recipientRole, submitBatch) =>
    `eval:goals-pending:${assignmentId}:${recipientRole}:${submitBatch}`,
  goalsApprovedByParty: (assignmentId, approverRole) =>
    `eval:goals-approved-by:${assignmentId}:${approverRole}`,
  goalsFullyLocked: (assignmentId, userId) =>
    `eval:goals-locked:${assignmentId}:${userId}`,
  deadlineReminder: (assignmentId, phase, deadlineDayIso) =>
    `eval:deadline-reminder:${assignmentId}:${phase}:${deadlineDayIso}`,
  assignmentExpired: (assignmentId, userId, closeReason) =>
    `eval:assignment-expired:${assignmentId}:${userId}:${closeReason}`,
};