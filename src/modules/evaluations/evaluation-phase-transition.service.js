import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { safeEvaluationNotify } from "./evaluation-notification-dedupe.service.js";
import { notifyParticipantsForPhaseStarted } from "./evaluation-participant-notify.service.js";

export const advanceAssignmentToDuringPhase = async (
  tx,
  { companyId, assignmentId, userId, auditAction = "EVALUATION_INITIAL_PHASE_COMPLETED" },
) => {
  const now = new Date();

  await tx.evaluationAssignment.update({
    where: { id: assignmentId },
    data: { currentPhase: "DURING" },
  });

  await tx.evaluationAssignmentPhase.updateMany({
    where: { assignmentId, companyId, phase: "INITIAL" },
    data: { status: "CLOSED", closedAt: now },
  });

  await tx.evaluationAssignmentPhase.updateMany({
    where: { assignmentId, companyId, phase: "DURING" },
    data: { status: "OPEN" },
  });

  if (userId) {
    await writeAuditLog(tx, {
      companyId,
      userId,
      action: auditAction,
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { currentPhase: "DURING", transitionedAt: now.toISOString() },
    });
  }

  await safeEvaluationNotify("during-phase-started", async () =>
    notifyParticipantsForPhaseStarted(tx, {
      companyId,
      assignmentId,
      phase: "DURING",
    }),
  );
};

export const advanceAssignmentToFinalPhase = async (
  tx,
  { companyId, assignmentId, userId, auditAction = "EVALUATION_DURING_PHASE_COMPLETED" },
) => {
  const now = new Date();

  await tx.evaluationAssignment.update({
    where: { id: assignmentId },
    data: { currentPhase: "FINAL" },
  });

  await tx.evaluationAssignmentPhase.updateMany({
    where: { assignmentId, companyId, phase: "DURING" },
    data: { status: "CLOSED", closedAt: now },
  });

  await tx.evaluationAssignmentPhase.updateMany({
    where: { assignmentId, companyId, phase: "FINAL" },
    data: { status: "OPEN" },
  });

  if (userId) {
    await writeAuditLog(tx, {
      companyId,
      userId,
      action: auditAction,
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { currentPhase: "FINAL", transitionedAt: now.toISOString() },
    });
  }

  await safeEvaluationNotify("final-phase-started", async () =>
    notifyParticipantsForPhaseStarted(tx, {
      companyId,
      assignmentId,
      phase: "FINAL",
    }),
  );
};