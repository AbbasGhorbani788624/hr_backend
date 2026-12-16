import { writeAuditLog } from "../audit-log/audit-log.writer.js";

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
};