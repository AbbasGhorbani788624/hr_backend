const terminalAssignmentStatuses = ["COMPLETED", "CLOSED", "CANCELLED"];

const completionWhere = (companyId, cycleId) => ({
  companyId,
  ...(cycleId ? { id: cycleId } : {}),
  status: "ACTIVE",
  assignments: {
    some: {},
    every: { status: { in: terminalAssignmentStatuses } },
  },
});

const updateResolvedCycles = async (prisma, { companyId, cycleId, completedAt }) => {
  const result = await prisma.evaluationCycle.updateMany({
    where: completionWhere(companyId, cycleId),
    data: {
      status: "COMPLETED",
      completedAt,
    },
  });

  return result.count;
};

export const completeEvaluationCycleIfResolved = async (
  prisma,
  { companyId, cycleId, completedAt = new Date() },
) =>
  (await updateResolvedCycles(prisma, { companyId, cycleId, completedAt })) === 1;

export const completeResolvedEvaluationCyclesForCompany = async (
  prisma,
  { companyId, completedAt = new Date() },
) => updateResolvedCycles(prisma, { companyId, completedAt });
