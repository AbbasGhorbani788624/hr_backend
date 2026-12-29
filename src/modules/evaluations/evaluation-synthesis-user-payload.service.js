import { createError } from "../../errors/error.js";
import { buildTopDownSynthesisConversationPayload } from "./evaluation-assignment-ai-synthesis-timeline.service.js";
import { expandFormSnapshotResponses } from "./evaluation-rating-scale-response.js";
import { SELF_ASSESSMENT_SUPPLEMENTARY_NOTE_QUESTION_ID } from "./evaluation-self-assessment-goal-form.service.js";
import { buildGoalAlignedFormUserPayload } from "./evaluation-self-assessment-analysis-user-payload.service.js";
import { FINAL_EVALUATION_SUPPLEMENTARY_NOTE_QUESTION_ID } from "./evaluation-final-goal-form.service.js";
import { resolveFinalFormPolicy } from "./evaluation-final-form.rules.js";
import { buildAdminTemplateFormUserPayload } from "./evaluation-admin-template-form-user-payload.service.js";

const pickSelfAssessmentAnalysis = (selfRow) => {
  const output = selfRow?.analysisOutput;
  if (!output || typeof output !== "object") {
    return null;
  }
  return {
    summary: typeof output.summary === "string" ? output.summary : "",
    strengths: Array.isArray(output.strengths) ? output.strengths : [],
    growthAreas: Array.isArray(output.growthAreas) ? output.growthAreas : [],
    goalAlignmentNotes:
      typeof output.goalAlignmentNotes === "string"
        ? output.goalAlignmentNotes
        : "",
  };
};

const loadSynthesisAssignmentContext = async (prisma, { companyId, assignmentId }) => {
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    include: {
      phases: { orderBy: { phase: "asc" } },
    },
  });
  if (!assignment) {
    throw createError("تخصیص یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }

  const [selfRow, finalRow, aiMessages, interactions] = await Promise.all([
    prisma.evaluationSelfAssessment.findFirst({
      where: { companyId, assignmentId, status: { in: ["SUBMITTED", "ANALYZED"] } },
      select: {
        analysisOutput: true,
        submittedResponsesSnapshot: true,
        responses: true,
        formSnapshot: { select: { schema: true } },
      },
    }),
    prisma.evaluationFormResponse.findFirst({
      where: { companyId, assignmentId, status: "SUBMITTED" },
      include: { formSnapshot: { select: { schema: true, formSource: true } } },
    }),
    prisma.evaluationAssignmentAiMessage.findMany({
      where: { companyId, assignmentId },
      orderBy: { createdAt: "asc" },
      select: {
        senderRole: true,
        content: true,
        responseBlocks: true,
        humanMessageId: true,
        createdAt: true,
      },
    }),
    prisma.evaluationInteraction.findMany({
      where: { companyId, assignmentId },
      orderBy: { createdAt: "asc" },
      select: {
        participantRole: true,
        publishedContent: true,
        processedContent: true,
        createdAt: true,
      },
    }),
  ]);

  if (!finalRow?.formSnapshot?.schema) {
    throw createError(
      "فرم نهایی هنوز ارسال نشده است",
      409,
      "FINAL_FORM_NOT_SUBMITTED",
    );
  }

  return {
    assignment,
    selfRow,
    finalRow,
    aiMessages,
    interactions,
  };
};

const buildEvaluatorFinalAssessmentPayload = (assignment, finalRow) => {
  const policy = resolveFinalFormPolicy(assignment);
  const finalSchema = finalRow.formSnapshot.schema;
  const finalResponses = expandFormSnapshotResponses(
    finalSchema,
    finalRow.submittedResponsesSnapshot ?? finalRow.responses ?? {},
  );

  if (policy.formStrategy === "GOAL_DERIVED") {
    return buildGoalAlignedFormUserPayload(finalSchema, finalResponses, {
      supplementaryNoteQuestionId: FINAL_EVALUATION_SUPPLEMENTARY_NOTE_QUESTION_ID,
      defaultFormTitle: "ارزیابی نهایی بر اساس اهداف عملکردی",
    });
  }

  return buildAdminTemplateFormUserPayload(finalSchema, finalResponses);
};

/**
 * User message body for SYNTHESIS_REPORT (all evaluation relationships).
 */
export const buildSynthesisUserPayload = async (
  prisma,
  { companyId, assignmentId },
) => {
  const { assignment, selfRow, finalRow, aiMessages, interactions } =
    await loadSynthesisAssignmentContext(prisma, { companyId, assignmentId });

  const selfSchema = selfRow?.formSnapshot?.schema ?? {};
  const selfResponses = selfRow
    ? expandFormSnapshotResponses(
        selfSchema,
        selfRow.submittedResponsesSnapshot ?? selfRow.responses ?? {},
      )
    : null;

  const selfAssessmentForm = selfRow
    ? buildGoalAlignedFormUserPayload(selfSchema, selfResponses, {
        supplementaryNoteQuestionId: SELF_ASSESSMENT_SUPPLEMENTARY_NOTE_QUESTION_ID,
        defaultFormTitle: "خودارزیابی",
      })
    : null;

  const conversation = buildTopDownSynthesisConversationPayload({
    assignmentPhases: assignment.phases,
    aiMessages,
    duringInteractions: interactions,
  });

  return {
    evaluateeSelfAssessment: {
      analysis: pickSelfAssessmentAnalysis(selfRow),
      form: selfAssessmentForm,
    },
    conversation,
    evaluatorFinalAssessment: buildEvaluatorFinalAssessmentPayload(
      assignment,
      finalRow,
    ),
  };
};

/** @deprecated Prefer buildSynthesisUserPayload */
export const buildTopDownSynthesisUserPayload = buildSynthesisUserPayload;