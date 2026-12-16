import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { advanceAssignmentToFinalPhase } from "./evaluation-phase-transition.service.js";
import { bootstrapFinalFormForAssignment } from "./evaluation-final-bootstrap.service.js";

export const processDuringPhaseExpirations = async (
  prisma,
  { companyId, userId = null, now = new Date(), env = process.env, fetchImpl = globalThis.fetch },
) => {
  const assignments = await prisma.evaluationAssignment.findMany({
    where: {
      companyId,
      status: "ACTIVE",
      currentPhase: "DURING",
      cycle: { status: "ACTIVE", duringEndsAt: { lt: now } },
    },
    select: { id: true },
  });

  const closed = [];
  const bootstrapResults = [];

  for (const assignment of assignments) {
    let advanced = false;
    await prisma.$transaction(async (tx) => {
      const still = await tx.evaluationAssignment.findFirst({
        where: {
          id: assignment.id,
          companyId,
          status: "ACTIVE",
          currentPhase: "DURING",
        },
      });
      if (!still) {
        return;
      }

      await advanceAssignmentToFinalPhase(tx, {
        companyId,
        assignmentId: assignment.id,
        userId,
        auditAction: "EVALUATION_DURING_PHASE_CLOSED",
      });
      advanced = true;
    });

    if (advanced) {
      closed.push(assignment.id);
      if (userId) {
        try {
          const boot = await bootstrapFinalFormForAssignment(prisma, {
            companyId,
            assignmentId: assignment.id,
            userId,
            env,
            fetchImpl,
          });
          bootstrapResults.push({ assignmentId: assignment.id, ...boot });
        } catch (error) {
          bootstrapResults.push({
            assignmentId: assignment.id,
            error: error instanceof Error ? error.message : "BOOTSTRAP_FAILED",
          });
        }
      }
    }
  }

  return {
    processedCount: closed.length,
    assignmentIds: closed,
    bootstrap: bootstrapResults,
  };
};