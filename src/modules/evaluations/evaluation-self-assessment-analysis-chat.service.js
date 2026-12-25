import { randomUUID } from "node:crypto";
import { buildGoalAlignedAnalysisGenerativePayload } from "./evaluation-goal-analysis-ui.service.js";

export const formatSelfAssessmentAnalysisChatContent = (analysis) => {
  if (!analysis || typeof analysis !== "object") {
    return "تحلیل خودارزیابی آماده شد.";
  }
  const lines = [];
  if (analysis.summary) {
    lines.push(`**جمع‌بندی**\n${analysis.summary}`);
  }
  if (Array.isArray(analysis.strengths) && analysis.strengths.length) {
    lines.push(
      `**نقاط قوت**\n${analysis.strengths.map((s) => `• ${s}`).join("\n")}`,
    );
  }
  if (Array.isArray(analysis.growthAreas) && analysis.growthAreas.length) {
    lines.push(
      `**حوزه‌های رشد**\n${analysis.growthAreas.map((s) => `• ${s}`).join("\n")}`,
    );
  }
  if (analysis.goalAlignmentNotes) {
    lines.push(`**هم‌راستایی با اهداف**\n${analysis.goalAlignmentNotes}`);
  }
  return lines.length
    ? lines.join("\n\n")
    : "تحلیل خودارزیابی آماده شد.";
};

export const postSelfAssessmentAnalysisChatMessage = async (
  prisma,
  {
    companyId,
    assignmentId,
    conversationId,
    humanMessageId,
    analysisOutput,
    formSchema = null,
    responses = null,
  },
) => {
  const generative = buildGoalAlignedAnalysisGenerativePayload({
    heading: "تحلیل خودارزیابی",
    analysis: analysisOutput,
    schema: formSchema,
    responses,
  });
  const content = generative.content;
  const prior = humanMessageId
    ? await prisma.evaluationAssignmentAiMessage.findFirst({
        where: {
          companyId,
          assignmentId,
          conversationId,
          senderRole: "AI",
          humanMessageId,
          content: { startsWith: "تحلیل خودارزیابی" },
        },
      })
    : null;
  if (prior) {
    return prior;
  }

  return prisma.evaluationAssignmentAiMessage.create({
    data: {
      id: randomUUID(),
      companyId,
      assignmentId,
      conversationId,
      senderRole: "AI",
      content,
      responseBlocks: generative.responseBlocks,
      humanMessageId: humanMessageId ?? null,
    },
  });
};