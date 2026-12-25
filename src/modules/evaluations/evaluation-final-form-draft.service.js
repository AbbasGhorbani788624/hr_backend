import { writeAuditLog } from "../audit-log/audit-log.writer.js";

/** Creates DRAFT EvaluationFormResponse when FINAL snapshot exists. */
export const createFinalFormDraftFromSnapshot = async (
  tx,
  { companyId, assignmentId, snapshotId, aiRunId = null, userId = null },
) => {
  const existing = await tx.evaluationFormResponse.findFirst({
    where: { companyId, assignmentId },
  });
  if (existing) {
    return existing;
  }

  const response = await tx.evaluationFormResponse.create({
    data: {
      companyId,
      assignmentId,
      formSnapshotId: snapshotId,
      aiRunId,
      status: "DRAFT",
      responses: {},
    },
  });

  if (userId) {
    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_FINAL_FORM_DRAFT_CREATED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { formResponseId: response.id, formSnapshotId: snapshotId },
    });
  }

  return response;
};