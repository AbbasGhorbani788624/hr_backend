/**
 * Assignments visible in company-admin goal approval cartable
 * (aligned with evaluation-participation-admin-approvals.service.js).
 */
export const adminGoalsApprovalQueueWhere = (companyId) => ({
  companyId,
  status: "ACTIVE",
  currentPhase: "INITIAL",
  goalsSubmittedForAgreementAt: { not: null },
  evaluatorGoalsApprovedAt: { not: null },
  companyAdminGoalsApprovedAt: null,
  goalsWorkflowStatus: "PENDING_APPROVAL",
  cycle: { status: "ACTIVE" },
});

export const countAdminGoalsApprovalQueue = async (prisma, { companyId }) =>
  prisma.evaluationAssignment.count({
    where: adminGoalsApprovalQueueWhere(companyId),
  });