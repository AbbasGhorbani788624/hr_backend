export const goalInclude = {
  revisions: { orderBy: { revisionNo: "asc" } },
};

export const assignmentHasAiGoalRevision = async (tx, { companyId, assignmentId }) => {
  const count = await tx.evaluationGoalRevision.count({
    where: {
      companyId,
      source: "AI_SUGGESTION",
      goal: { assignmentId, companyId },
    },
  });
  return count > 0;
};