/**
 * Active evaluation cycle for tenant home metrics (single source of truth).
 */
export const findActiveEvaluationCycle = async (prisma, companyId) =>
  prisma.evaluationCycle.findFirst({
    where: { companyId, status: "ACTIVE" },
    orderBy: { cycleNumber: "desc" },
    select: {
      id: true,
      name: true,
      cycleNumber: true,
      status: true,
    },
  });

export const assertActiveCycleForCompany = async (prisma, companyId, cycleId) => {
  if (!cycleId) {
    return null;
  }
  return prisma.evaluationCycle.findFirst({
    where: { id: cycleId, companyId, status: "ACTIVE" },
    select: { id: true, name: true, cycleNumber: true, status: true },
  });
};