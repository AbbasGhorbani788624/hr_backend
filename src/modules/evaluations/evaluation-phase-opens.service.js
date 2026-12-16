import { writeAuditLog } from "../audit-log/audit-log.writer.js";

/**
 * Opens assignment phase rows when opensAt has passed (no automatic deadline extension).
 */
export const processEvaluationPhaseOpens = async (
  prisma,
  { companyId, userId = null, now = new Date() },
) => {
  const assignments = await prisma.evaluationAssignment.findMany({
    where: { companyId, status: "ACTIVE", currentPhase: { not: null } },
    select: { id: true, currentPhase: true },
  });

  const opened = [];

  for (const assignment of assignments) {
    const phaseRow = await prisma.evaluationAssignmentPhase.findFirst({
      where: {
        companyId,
        assignmentId: assignment.id,
        phase: assignment.currentPhase,
        status: "UPCOMING",
        opensAt: { lte: now },
      },
    });
    if (!phaseRow) {
      continue;
    }

    await prisma.$transaction(async (tx) => {
      const updated = await tx.evaluationAssignmentPhase.updateMany({
        where: {
          id: phaseRow.id,
          companyId,
          status: "UPCOMING",
        },
        data: { status: "OPEN" },
      });
      if (updated.count === 0) {
        return;
      }

      if (userId) {
        await writeAuditLog(tx, {
          companyId,
          userId,
          action: "EVALUATION_PHASE_OPENED",
          entityType: "EVALUATION_ASSIGNMENT",
          entityId: assignment.id,
          newValues: { phase: assignment.currentPhase, openedAt: now.toISOString() },
        });
      }
    });

    opened.push({ assignmentId: assignment.id, phase: assignment.currentPhase });
  }

  return { openedCount: opened.length, opened };
};