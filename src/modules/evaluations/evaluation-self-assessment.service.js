import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { advanceAssignmentToDuringPhase } from "./evaluation-phase-transition.service.js";
import { generateSelfAssessmentFormWithAi } from "./evaluation-self-assessment-ai.service.js";
import {
  assertSnapshotIsSelfAssessment,
  validateSelfAssessmentResponses,
} from "./evaluation-self-assessment-response.validation.js";
import {
  assertActorIsAssignmentEvaluatee,
  assertAssignmentActiveInitialPhase,
  loadAssignmentForParticipation,
} from "./evaluation-participation.authorization.js";
import { mapSelfAssessment } from "./evaluation.serialization.js";

const assertAllGoalsLocked = async (prisma, { companyId, assignmentId }) => {
  const unlocked = await prisma.evaluationGoal.count({
    where: { companyId, assignmentId, status: { not: "LOCKED" } },
  });
  const locked = await prisma.evaluationGoal.count({
    where: { companyId, assignmentId, status: "LOCKED" },
  });
  if (locked === 0 || unlocked > 0) {
    throw createError(
      "همه اهداف باید قفل شده باشند",
      409,
      "GOALS_NOT_LOCKED",
    );
  }
  return prisma.evaluationGoal.findMany({
    where: { companyId, assignmentId, status: "LOCKED" },
    orderBy: { sortOrder: "asc" },
  });
};

const loadSelfAssessmentRow = async (prisma, { companyId, assignmentId }) =>
  prisma.evaluationSelfAssessment.findFirst({
    where: { companyId, assignmentId },
    include: {
      formSnapshot: true,
      aiRun: { select: { id: true, status: true, kind: true } },
    },
  });

export const getSelfAssessmentForAssignment = async (
  prisma,
  { companyId, assignmentId },
) => {
  const row = await loadSelfAssessmentRow(prisma, { companyId, assignmentId });
  if (!row) {
    return null;
  }
  return mapSelfAssessment(row);
};

export const generateSelfAssessmentForm = async (
  prisma,
  { companyId, assignmentId, userId, userPrompt, env, fetchImpl },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertAssignmentActiveInitialPhase(assignment);
  await assertActorIsAssignmentEvaluatee(prisma, userId, companyId, assignment);
  const lockedGoals = await assertAllGoalsLocked(prisma, { companyId, assignmentId });

  const existing = await loadSelfAssessmentRow(prisma, { companyId, assignmentId });
  if (existing?.status === "SUBMITTED") {
    throw createError("خودارزیابی ارسال شده است", 409, "SELF_ASSESSMENT_SUBMITTED");
  }
  if (existing?.status === "DRAFT") {
    return mapSelfAssessment(existing);
  }

  const existingSnapshot = await prisma.evaluationFormSnapshot.findFirst({
    where: { companyId, assignmentId, kind: "SELF_ASSESSMENT" },
  });
  if (existingSnapshot) {
    throw createError(
      "فرم خودارزیابی قبلاً ایجاد شده است",
      409,
      "SELF_ASSESSMENT_ALREADY_EXISTS",
    );
  }

  const aiResult = await generateSelfAssessmentFormWithAi(prisma, {
    companyId,
    assignment,
    lockedGoals,
    userId,
    userPrompt,
    env,
    fetchImpl,
  });

  const created = await prisma.$transaction(async (tx) => {
    const snapshot = await tx.evaluationFormSnapshot.create({
      data: {
        companyId,
        assignmentId,
        kind: "SELF_ASSESSMENT",
        formSource: "AI_GENERATED",
        templateId: null,
        templateVersion: null,
        schema: aiResult.schema,
      },
    });

    const assessment = await tx.evaluationSelfAssessment.create({
      data: {
        companyId,
        assignmentId,
        formSnapshotId: snapshot.id,
        aiRunId: aiResult.aiRunId,
        status: "DRAFT",
        responses: {},
      },
      include: { formSnapshot: true, aiRun: { select: { id: true, status: true, kind: true } } },
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_SELF_ASSESSMENT_FORM_GENERATED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { formSnapshotId: snapshot.id, aiRunId: aiResult.aiRunId },
    });

    return assessment;
  });

  return mapSelfAssessment(created);
};

export const updateSelfAssessmentResponses = async (
  prisma,
  { companyId, assignmentId, userId, responses },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertAssignmentActiveInitialPhase(assignment);
  await assertActorIsAssignmentEvaluatee(prisma, userId, companyId, assignment);

  const row = await loadSelfAssessmentRow(prisma, { companyId, assignmentId });
  if (!row) {
    throw createError("خودارزیابی یافت نشد", 404, "SELF_ASSESSMENT_NOT_FOUND");
  }
  if (row.status === "SUBMITTED") {
    throw createError("پس از ارسال قابل ویرایش نیست", 409, "SELF_ASSESSMENT_SUBMITTED");
  }

  assertSnapshotIsSelfAssessment(row.formSnapshot);
  const normalized = validateSelfAssessmentResponses(
    row.formSnapshot.schema,
    responses,
  );

  const updated = await prisma.evaluationSelfAssessment.update({
    where: { id: row.id },
    data: { responses: normalized },
    include: { formSnapshot: true, aiRun: { select: { id: true, status: true, kind: true } } },
  });

  return mapSelfAssessment(updated);
};

export const submitSelfAssessment = async (
  prisma,
  { companyId, assignmentId, userId, responses },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertAssignmentActiveInitialPhase(assignment);
  await assertActorIsAssignmentEvaluatee(prisma, userId, companyId, assignment);

  const row = await loadSelfAssessmentRow(prisma, { companyId, assignmentId });
  if (!row) {
    throw createError("خودارزیابی یافت نشد", 404, "SELF_ASSESSMENT_NOT_FOUND");
  }
  if (row.status === "SUBMITTED") {
    throw createError("قبلاً ارسال شده است", 409, "SELF_ASSESSMENT_SUBMITTED");
  }

  assertSnapshotIsSelfAssessment(row.formSnapshot);
  if (row.formSnapshot.assignmentId !== assignmentId) {
    throw createError("snapshot به این تخصیص تعلق ندارد", 422, "SNAPSHOT_ASSIGNMENT_MISMATCH");
  }

  const mergedResponses =
    responses !== undefined
      ? validateSelfAssessmentResponses(row.formSnapshot.schema, responses)
      : validateSelfAssessmentResponses(row.formSnapshot.schema, row.responses);

  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const assessment = await tx.evaluationSelfAssessment.update({
      where: { id: row.id },
      data: {
        responses: mergedResponses,
        status: "SUBMITTED",
        submittedAt: now,
      },
      include: {
        formSnapshot: true,
        aiRun: { select: { id: true, status: true, kind: true } },
      },
    });

    await advanceAssignmentToDuringPhase(tx, {
      companyId,
      assignmentId,
      userId,
      auditAction: "EVALUATION_SELF_ASSESSMENT_SUBMITTED",
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_SELF_ASSESSMENT_SUBMITTED",
      entityType: "EVALUATION_SELF_ASSESSMENT",
      entityId: assessment.id,
      newValues: { submittedAt: now.toISOString() },
    });

    return assessment;
  });

  return mapSelfAssessment(updated);
};
