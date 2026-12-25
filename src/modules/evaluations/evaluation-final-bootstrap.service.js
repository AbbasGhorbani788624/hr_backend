import { createGoalDerivedFinalFormSnapshot } from "./evaluation-final-goal-form-create.service.js";
import { createFinalFormDraftFromSnapshot } from "./evaluation-final-form-draft.service.js";
import { resolveFinalFormPolicy } from "./evaluation-final-form.rules.js";
import { ensureExternalAccessGrantForFinalPhase } from "./evaluation-external-access-grant.service.js";
import {
  buildFrozenFormSchemaFromTemplate,
  resolvePublishedTemplateForRelationship,
} from "./evaluation-form-snapshot.service.js";

export { createFinalFormDraftFromSnapshot } from "./evaluation-final-form-draft.service.js";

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

  const finalPolicy = resolveFinalFormPolicy(assignment);
  if (finalPolicy.formStrategy === "GOAL_DERIVED") {
    let snapshot = await prisma.evaluationFormSnapshot.findFirst({
      where: { companyId, assignmentId, kind: "FINAL_EVALUATION" },
    });

    if (!snapshot) {
      const row = await createGoalDerivedFinalFormSnapshot(prisma, {
        companyId,
        assignment,
        userId,
      });
      snapshot = row.formSnapshot;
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