import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { runSelfAssessmentAnalysis } from "./evaluation-self-assessment-analysis.service.js";
import { deliverSelfAssessmentAnalysisToChat } from "./evaluation-self-assessment-analysis-chat.service.js";
import { SELF_ASSESSMENT_ANALYSIS_IN_PROGRESS_CODE } from "./evaluation-self-assessment-analysis.service.js";
import { buildGoalAlignedSelfAssessmentSchema } from "./evaluation-self-assessment-goal-form.service.js";
import { mapEvaluationGoal } from "./evaluation.serialization.js";
import { getOrCreateSharedAssignmentAiConversation } from "./evaluation-assignment-ai-conversation.service.js";
import {
  mapSelfAssessmentForApi,
  resolveSelfAssessmentDisplayStatus,
} from "./evaluation-self-assessment-display.js";
import {
  assertSnapshotIsSelfAssessment,
  validateSelfAssessmentResponses,
} from "./evaluation-self-assessment-response.validation.js";
import {
  assertActorIsAssignmentEvaluatee,
  assertInitialPhaseOpenForWritableOperations,
  loadAssignmentForParticipation,
} from "./evaluation-participation.authorization.js";

const includeSelfAssessment = {
  formSnapshot: true,
  aiRun: { select: { id: true, status: true, kind: true } },
};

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

export const loadSelfAssessmentRow = async (prisma, { companyId, assignmentId }) =>
  prisma.evaluationSelfAssessment.findFirst({
    where: { companyId, assignmentId },
    include: includeSelfAssessment,
  });

const assertSelfAssessmentEditable = (row) => {
  if (row.status === "SUBMITTED" || row.status === "ANALYZED") {
    throw createError("پس از ارسال قابل ویرایش نیست", 409, "SELF_ASSESSMENT_SUBMITTED");
  }
};

/** Create form in INITIAL, or catch up in early DURING if still no draft row. */
const assertCanCreateSelfAssessmentForm = (assignment) => {
  if (assignment.status !== "ACTIVE") {
    throw createError("تخصیص در وضعیت فعال نیست", 409, "ASSIGNMENT_NOT_ACTIVE");
  }
  if (assignment.currentPhase === "INITIAL" || assignment.currentPhase === "DURING") {
    return;
  }
  throw createError(
    "تولید فرم خودارزیابی در این مرحله مجاز نیست",
    409,
    "ASSIGNMENT_NOT_IN_INITIAL",
  );
};

const createSelfAssessmentDraft = async (
  prisma,
  {
    companyId,
    assignmentId,
    assignment,
    userId,
    userPrompt,
    messageSenderRole = "EVALUATEE",
    env,
    fetchImpl,
  },
) => {
  const lockedGoals = await assertAllGoalsLocked(prisma, { companyId, assignmentId });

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

  const mappedGoals = lockedGoals.map(mapEvaluationGoal);
  const schemaForSnapshot = buildGoalAlignedSelfAssessmentSchema(mappedGoals);
  const aiRunId = null;

  return prisma.$transaction(async (tx) => {
    const snapshot = await tx.evaluationFormSnapshot.create({
      data: {
        companyId,
        assignmentId,
        kind: "SELF_ASSESSMENT",
        formSource: "GOAL_DERIVED",
        templateId: null,
        templateVersion: null,
        schema: schemaForSnapshot,
      },
    });

    const assessment = await tx.evaluationSelfAssessment.create({
      data: {
        companyId,
        assignmentId,
        formSnapshotId: snapshot.id,
        aiRunId,
        status: "DRAFT",
        responses: {},
      },
      include: includeSelfAssessment,
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_SELF_ASSESSMENT_FORM_GENERATED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: {
        formSnapshotId: snapshot.id,
        formSource: "GOAL_DERIVED",
        aiRunId,
        evaluateeNote: userPrompt?.trim() || null,
        messageSenderRole,
      },
    });

    const conversation = await getOrCreateSharedAssignmentAiConversation(tx, {
      companyId,
      assignmentId,
      createdByUserId: userId,
    });

    return tx.evaluationSelfAssessment.update({
      where: { id: assessment.id },
      data: { conversationId: conversation.id },
      include: includeSelfAssessment,
    });
  });
};

export const scheduleSelfAssessmentAnalysis = (
  prisma,
  {
    companyId,
    assignmentId,
    selfAssessmentId,
    userId,
    env,
    fetchImpl,
    analysisChatContext = null,
  },
) => {
  setImmediate(() => {
    runSelfAssessmentAnalysis(prisma, {
      companyId,
      assignmentId,
      selfAssessmentId,
      userId,
      env,
      fetchImpl,
      inProgressPolicy: "skip",
    })
      .then(async (row) => {
        if (row?.status !== "ANALYZED" || !row?.analysisOutput) {
          return;
        }
        if (row.analysisChatPostedAt) {
          return;
        }
        try {
          await deliverSelfAssessmentAnalysisToChat(prisma, {
            companyId,
            assignmentId,
            userId,
            analyzedRow: row,
            analysisChatContext,
          });
        } catch (deliveryError) {
          // eslint-disable-next-line no-console -- operator visibility for chat delivery
          console.error("[evaluation] self-assessment analysis chat delivery failed", {
            companyId,
            assignmentId,
            selfAssessmentId: row.id,
            message:
              deliveryError instanceof Error
                ? deliveryError.message
                : String(deliveryError),
          });
        }
      })
      .catch((error) => {
        if (error?.code === SELF_ASSESSMENT_ANALYSIS_IN_PROGRESS_CODE) {
          return;
        }
        // AI errors persisted on row.analysisError; submit must not fail.
      });
  });
};

export const getSelfAssessmentForAssignment = async (
  prisma,
  { companyId, assignmentId },
) => loadSelfAssessmentRow(prisma, { companyId, assignmentId });

export const startSelfAssessmentSession = async (
  prisma,
  { companyId, assignmentId, userId, userPrompt, env, fetchImpl, now = new Date() },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertInitialPhaseOpenForWritableOperations(assignment, now);
  await assertActorIsAssignmentEvaluatee(prisma, userId, companyId, assignment);

  let row = await loadSelfAssessmentRow(prisma, { companyId, assignmentId });
  if (!row) {
    row = await createSelfAssessmentDraft(prisma, {
      companyId,
      assignmentId,
      assignment,
      userId,
      userPrompt,
      env,
      fetchImpl,
    });
  } else if (row.status === "DRAFT" && !row.formSnapshot) {
    throw createError("خودارزیابی ناقص است", 500, "SELF_ASSESSMENT_INVALID");
  }

  const conversation = await getOrCreateSharedAssignmentAiConversation(prisma, {
    companyId,
    assignmentId,
    createdByUserId: userId,
  });

  if (row.conversationId !== conversation.id) {
    row = await prisma.evaluationSelfAssessment.update({
      where: { id: row.id },
      data: { conversationId: conversation.id },
      include: includeSelfAssessment,
    });
  }

  return {
    conversationId: conversation.id,
    displayStatus: resolveSelfAssessmentDisplayStatus(row),
    assessment: mapSelfAssessmentForApi(row, { role: "evaluatee" }),
  };
};

export const generateSelfAssessmentForm = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    userPrompt,
    messageSenderRole = "EVALUATEE",
    env,
    fetchImpl,
    now = new Date(),
  },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await assertActorIsAssignmentEvaluatee(prisma, userId, companyId, assignment);

  const existing = await loadSelfAssessmentRow(prisma, { companyId, assignmentId });
  if (existing) {
    assertSelfAssessmentEditable(existing);
    return mapSelfAssessmentForApi(existing, { role: "evaluatee" });
  }

  assertCanCreateSelfAssessmentForm(assignment);
  if (assignment.currentPhase === "INITIAL") {
    assertInitialPhaseOpenForWritableOperations(assignment, now);
  }

  const created = await createSelfAssessmentDraft(prisma, {
    companyId,
    assignmentId,
    assignment,
    userId,
    userPrompt,
    messageSenderRole,
    env,
    fetchImpl,
  });

  return mapSelfAssessmentForApi(created, { role: "evaluatee" });
};

export const updateSelfAssessmentResponses = async (
  prisma,
  { companyId, assignmentId, userId, responses, now = new Date() },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertInitialPhaseOpenForWritableOperations(assignment, now);
  await assertActorIsAssignmentEvaluatee(prisma, userId, companyId, assignment);

  const row = await loadSelfAssessmentRow(prisma, { companyId, assignmentId });
  if (!row) {
    throw createError("خودارزیابی یافت نشد", 404, "SELF_ASSESSMENT_NOT_FOUND");
  }
  assertSelfAssessmentEditable(row);

  assertSnapshotIsSelfAssessment(row.formSnapshot);
  const normalized = validateSelfAssessmentResponses(
    row.formSnapshot.schema,
    responses,
  );

  const updated = await prisma.evaluationSelfAssessment.update({
    where: { id: row.id },
    data: { responses: normalized },
    include: includeSelfAssessment,
  });

  return mapSelfAssessmentForApi(updated, { role: "evaluatee" });
};

export const submitSelfAssessment = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    responses,
    env = process.env,
    fetchImpl = globalThis.fetch,
    analysisChatContext = null,
    scheduleAnalysis = true,
    now = new Date(),
  },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertInitialPhaseOpenForWritableOperations(assignment, now);
  await assertActorIsAssignmentEvaluatee(prisma, userId, companyId, assignment);

  const row = await loadSelfAssessmentRow(prisma, { companyId, assignmentId });
  if (!row) {
    throw createError("خودارزیابی یافت نشد", 404, "SELF_ASSESSMENT_NOT_FOUND");
  }
  if (row.status === "SUBMITTED" || row.status === "ANALYZED") {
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

  // eslint-disable-next-line no-console -- operator visibility for self-assessment payload
  console.log("[evaluation] self-assessment submit", {
    companyId,
    assignmentId,
    userId,
    selfAssessmentId: row.id,
    responseKeys: Object.keys(mergedResponses),
    responses: mergedResponses,
  });

  const submittedAt = now;

  const updated = await prisma.$transaction(async (tx) => {
    const assessment = await tx.evaluationSelfAssessment.update({
      where: { id: row.id },
      data: {
        responses: mergedResponses,
        submittedResponsesSnapshot: mergedResponses,
        status: "SUBMITTED",
        submittedAt,
        analysisError: null,
        analysisOutput: null,
        analysisChatPostedAt: null,
        analysisChatPostError: null,
      },
      include: includeSelfAssessment,
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_SELF_ASSESSMENT_SUBMITTED",
      entityType: "EVALUATION_SELF_ASSESSMENT",
      entityId: assessment.id,
      newValues: { submittedAt: submittedAt.toISOString() },
    });

    return assessment;
  });

  if (scheduleAnalysis) {
    scheduleSelfAssessmentAnalysis(prisma, {
      companyId,
      assignmentId,
      selfAssessmentId: updated.id,
      userId,
      env,
      fetchImpl,
      analysisChatContext,
    });
  }

  return mapSelfAssessmentForApi(updated, { role: "evaluatee" });
};

export const retrySelfAssessmentAnalysis = async (
  prisma,
  { companyId, assignmentId, userId, env, fetchImpl },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await assertActorIsAssignmentEvaluatee(prisma, userId, companyId, assignment);

  const row = await loadSelfAssessmentRow(prisma, { companyId, assignmentId });
  if (!row) {
    throw createError("خودارزیابی یافت نشد", 404, "SELF_ASSESSMENT_NOT_FOUND");
  }
  if (row.status !== "SUBMITTED" && row.status !== "ANALYZED") {
    throw createError(
      "تحلیل فقط پس از ارسال مجاز است",
      409,
      "SELF_ASSESSMENT_NOT_SUBMITTED",
    );
  }
  if (row.status === "ANALYZED" && row.analysisOutput) {
    if (!row.analysisChatPostedAt) {
      await deliverSelfAssessmentAnalysisToChat(prisma, {
        companyId,
        assignmentId,
        userId,
        analyzedRow: row,
      });
    }
    const fresh = await loadSelfAssessmentRow(prisma, {
      companyId,
      assignmentId,
    });
    return mapSelfAssessmentForApi(fresh, { role: "evaluatee" });
  }

  const analyzed = await runSelfAssessmentAnalysis(prisma, {
    companyId,
    assignmentId,
    selfAssessmentId: row.id,
    userId,
    env,
    fetchImpl,
    inProgressPolicy: "throw",
  });

  if (analyzed?.status === "ANALYZED" && analyzed.analysisOutput && !analyzed.analysisChatPostedAt) {
    await deliverSelfAssessmentAnalysisToChat(prisma, {
      companyId,
      assignmentId,
      userId,
      analyzedRow: analyzed,
    });
  }

  const fresh = await loadSelfAssessmentRow(prisma, { companyId, assignmentId });
  return mapSelfAssessmentForApi(fresh, { role: "evaluatee" });
};