import { createError } from "../../errors/error.js";
import { expandFormSnapshotResponses } from "./evaluation-rating-scale-response.js";
import { mapInteractionForViewer } from "./evaluation-interaction.serialization.js";

export const buildEvaluationAnalysisInputSnapshot = async (
  prisma,
  { companyId, assignmentId },
) => {
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    include: {
      cycle: { select: { id: true, name: true, cycleNumber: true } },
    },
  });
  if (!assignment) {
    throw createError("تخصیص یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }

  const [goals, selfAssessment, finalForm, interactions, evidence] = await Promise.all([
    prisma.evaluationGoal.findMany({
      where: { companyId, assignmentId, status: "LOCKED" },
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        title: true,
        successCriteria: true,
        ratingScale: true,
        sortOrder: true,
      },
    }),
    prisma.evaluationSelfAssessment.findFirst({
      where: {
        companyId,
        assignmentId,
        status: { in: ["SUBMITTED", "ANALYZED"] },
      },
      select: {
        status: true,
        responses: true,
        submittedResponsesSnapshot: true,
        submittedAt: true,
        analysisOutput: true,
        formSnapshot: { select: { schema: true } },
      },
    }),
    prisma.evaluationFormResponse.findFirst({
      where: { companyId, assignmentId, status: "SUBMITTED" },
      include: {
        formSnapshot: { select: { kind: true, formSource: true, schema: true } },
      },
    }),
    prisma.evaluationInteraction.findMany({
      where: { companyId, assignmentId },
      orderBy: { createdAt: "asc" },
    }),
    prisma.evaluationEvidence.findMany({
      where: { companyId, assignmentId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        source: true,
        category: true,
        title: true,
        description: true,
        fileId: true,
        createdAt: true,
      },
    }),
  ]);

  if (!finalForm) {
    throw createError(
      "فرم نهایی هنوز ارسال نشده است",
      409,
      "FINAL_FORM_NOT_SUBMITTED",
    );
  }

  const duringNotes = {
    evaluatorPublished: interactions
      .filter((row) => row.participantRole === "EVALUATOR")
      .map((row) => ({
        id: row.id,
        at: row.createdAt,
        message: mapInteractionForViewer(row, "EVALUATEE").counterpartMessage,
      })),
    evaluateePublished: interactions
      .filter((row) => row.participantRole === "EVALUATEE")
      .map((row) => ({
        id: row.id,
        at: row.createdAt,
        message: mapInteractionForViewer(row, "EVALUATOR").counterpartMessage,
      })),
  };

  const formSchema = finalForm.formSnapshot?.schema;
  const expandedFinalResponses = expandFormSnapshotResponses(
    formSchema,
    finalForm.submittedResponsesSnapshot ?? finalForm.responses ?? {},
  );
  const selfSchema = selfAssessment?.formSnapshot?.schema;
  const expandedSelfResponses = selfAssessment
    ? expandFormSnapshotResponses(
        selfSchema,
        selfAssessment.submittedResponsesSnapshot ??
          selfAssessment.responses ??
          {},
      )
    : null;

  const finalFormQuestions = Array.isArray(formSchema?.questions)
    ? formSchema.questions
        .slice()
        .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0))
        .map((question) => ({
          questionId: question.id,
          text: question.prompt,
          type: question.questionType,
          required: question.required,
          order: question.sortOrder,
          config: question.config ?? {},
          options: question.config?.options ?? [],
          ratingScale:
            question.questionType === "RATING_SCALE"
              ? {
                  min: question.config?.min ?? 1,
                  max: question.config?.max ?? 5,
                  minLabel: question.config?.minLabel ?? null,
                  maxLabel: question.config?.maxLabel ?? null,
                }
              : null,
          answer: expandedFinalResponses?.[question.id] ?? null,
        }))
    : [];

  return {
    assignmentId,
    companyId,
    relationship: assignment.relationship,
    cycle: assignment.cycle,
    orgSnapshot: assignment.orgSnapshot,
    evaluateeEmployeeId: assignment.evaluateeEmployeeId,
    evaluatorEmployeeId: assignment.evaluatorEmployeeId,
    evaluatorExternalContactId: assignment.evaluatorExternalContactId,
    lockedGoals: goals,
    selfAssessment: selfAssessment
      ? {
          status: selfAssessment.status,
          submittedAt: selfAssessment.submittedAt,
          responses: expandedSelfResponses,
          analysis:
            selfAssessment.analysisOutput &&
            typeof selfAssessment.analysisOutput === "object"
              ? selfAssessment.analysisOutput
              : null,
        }
      : null,
    finalForm: {
      submittedAt: finalForm.submittedAt,
      responses: expandedFinalResponses,
      formSource: finalForm.formSnapshot?.formSource,
      schemaQuestionCount: finalFormQuestions.length,
      questions: finalFormQuestions,
    },
    duringInteractions: duringNotes,
    evidence,
    capturedAt: new Date().toISOString(),
  };
};