import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { generateTopDownFinalFormWithAi } from "./evaluation-final-form-ai.service.js";
import { ensureExternalAccessGrantForFinalPhase } from "./evaluation-external-access-grant.service.js";
import {
  buildFrozenFormSchemaFromTemplate,
  resolvePublishedTemplateForRelationship,
} from "./evaluation-form-snapshot.service.js";

/**
 * Creates DRAFT EvaluationFormResponse when FINAL snapshot exists (admin templates).
 */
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

/** Create per-assignment FINAL snapshot from cycle template when activation skipped it. */
export const ensureAdminFinalSnapshotForAssignment = async (
  prisma,
  { companyId, assignment },
) => {
  const existing = await prisma.evaluationFormSnapshot.findFirst({
    where: {
      companyId,
      assignmentId: assignment.id,
      kind: "FINAL_EVALUATION",
    },
  });
  if (existing) {
    return existing;
  }

  if (!assignment.relationship || assignment.relationship === "TOP_DOWN") {
    return null;
  }

  const cycle =
    assignment.cycle ??
    (await prisma.evaluationCycle.findFirst({
      where: { id: assignment.cycleId, companyId },
      select: { formTemplateByRelationship: true },
    }));
  if (!cycle) {
    return null;
  }

  const template = await resolvePublishedTemplateForRelationship(prisma, {
    companyId,
    relationship: assignment.relationship,
    formTemplateByRelationship: cycle.formTemplateByRelationship,
  });
  if (!template) {
    return null;
  }

  const schema = buildFrozenFormSchemaFromTemplate(template, template.questions);
  return prisma.evaluationFormSnapshot.create({
    data: {
      companyId,
      assignmentId: assignment.id,
      kind: "FINAL_EVALUATION",
      formSource: "ADMIN_DEFINED",
      templateId: template.id,
      templateVersion: template.version,
      schema,
    },
  });
};

const attachExternalAccessIfNeeded = async (prisma, base, { companyId, assignmentId, userId }) => {
  const externalAccess = await ensureExternalAccessGrantForFinalPhase(prisma, {
    companyId,
    assignmentId,
    userId,
  });
  return { ...base, externalAccess };
};

export const bootstrapFinalFormForAssignment = async (
  prisma,
  { companyId, assignmentId, userId, env = process.env, fetchImpl = globalThis.fetch },
) => {
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    include: {
      cycle: { select: { formTemplateByRelationship: true } },
    },
  });
  if (!assignment || assignment.currentPhase !== "FINAL") {
    return { skipped: true, reason: "NOT_IN_FINAL" };
  }

  const existing = await prisma.evaluationFormResponse.findFirst({
    where: { companyId, assignmentId },
  });
  if (existing) {
    return { skipped: true, reason: "ALREADY_EXISTS", formResponseId: existing.id };
  }

  if (assignment.relationship === "TOP_DOWN") {
    let snapshot = await prisma.evaluationFormSnapshot.findFirst({
      where: { companyId, assignmentId, kind: "FINAL_EVALUATION" },
    });

    if (!snapshot) {
      const aiResult = await generateTopDownFinalFormWithAi(prisma, {
        companyId,
        assignment,
        userId,
        env,
        fetchImpl,
      });

      snapshot = await prisma.$transaction(async (tx) => {
        const createdSnapshot = await tx.evaluationFormSnapshot.create({
          data: {
            companyId,
            assignmentId,
            kind: "FINAL_EVALUATION",
            formSource: "AI_GENERATED",
            templateId: null,
            templateVersion: null,
            schema: aiResult.schema,
          },
        });

        await createFinalFormDraftFromSnapshot(tx, {
          companyId,
          assignmentId,
          snapshotId: createdSnapshot.id,
          aiRunId: aiResult.aiRunId,
          userId,
        });

        return createdSnapshot;
      });

      return attachExternalAccessIfNeeded(
        prisma,
        { skipped: false, formResponseCreated: true, snapshotId: snapshot.id },
        { companyId, assignmentId, userId },
      );
    }

    await prisma.$transaction(async (tx) => {
      await createFinalFormDraftFromSnapshot(tx, {
        companyId,
        assignmentId,
        snapshotId: snapshot.id,
        userId,
      });
    });

    return attachExternalAccessIfNeeded(
      prisma,
      { skipped: false, formResponseCreated: true, snapshotId: snapshot.id },
      { companyId, assignmentId, userId },
    );
  }

  let snapshot = await prisma.evaluationFormSnapshot.findFirst({
    where: { companyId, assignmentId, kind: "FINAL_EVALUATION" },
  });
  if (!snapshot) {
    snapshot = await ensureAdminFinalSnapshotForAssignment(prisma, {
      companyId,
      assignment,
    });
  }
  if (!snapshot) {
    return { skipped: true, reason: "MISSING_FINAL_SNAPSHOT" };
  }

  await prisma.$transaction(async (tx) => {
    await createFinalFormDraftFromSnapshot(tx, {
      companyId,
      assignmentId,
      snapshotId: snapshot.id,
      userId,
    });
  });

  return attachExternalAccessIfNeeded(
    prisma,
    { skipped: false, formResponseCreated: true, snapshotId: snapshot.id },
    { companyId, assignmentId, userId },
  );
};