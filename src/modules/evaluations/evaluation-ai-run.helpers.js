export const evaluationAiRunFailureMessage = (error) =>
  error instanceof Error ? error.message : "AI_ERROR";

export const markEvaluationAiRunFailed = async (prisma, aiRunId, error) => {
  await prisma.evaluationAiRun.update({
    where: { id: aiRunId },
    data: {
      status: "FAILED",
      error: evaluationAiRunFailureMessage(error),
    },
  });
};

export const markEvaluationAiRunFailedWithCode = async (prisma, aiRunId, errorCode) => {
  await prisma.evaluationAiRun.update({
    where: { id: aiRunId },
    data: { status: "FAILED", error: errorCode },
  });
};

export const markEvaluationAiRunCompleted = async (
  prisma,
  aiRunId,
  { output, model },
) => {
  await prisma.evaluationAiRun.update({
    where: { id: aiRunId },
    data: {
      status: "COMPLETED",
      output,
      model: model ?? null,
    },
  });
};