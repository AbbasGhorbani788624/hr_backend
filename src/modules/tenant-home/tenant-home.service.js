import { createError } from "../../errors/error.js";
import { assertCompanyAdmin } from "../../middleware/companyAdmin.js";
import { getOrgStructureOverview } from "../org-structure/org-structure.service.js";
import { buildOrgContextMapForEmployees } from "../org-structure/employee-org-context.service.js";
import { adminGoalsApprovalQueueWhere } from "../evaluations/evaluation-admin-goals-approval-queue.query.js";
import { getCycleAssignmentOverview } from "../evaluations/evaluation-cycle-assignment-overview.service.js";
import { buildNotificationListWhere } from "../notifications/notification-action-required.js";
import { mapCycle } from "../evaluations/evaluation.serialization.js";
import {
  buildOnboardingFocusItems,
  deriveTenantHomeDashboardMode,
} from "./tenant-home-dashboard-mode.js";
import { findActiveEvaluationCycle } from "./tenant-home-evaluation-cycle.util.js";
import { resolveTenantHomeEvaluationInsights } from "./tenant-home-evaluation-insights.service.js";

const isOrgPlacementComplete = (orgContext) => {
  if (!orgContext) {
    return false;
  }
  return (
    orgContext.positionAssignmentTiming === "ACTIVE" &&
    orgContext.jobAssignmentTiming === "ACTIVE" &&
    Boolean(orgContext.workDepartmentName) &&
    Boolean(orgContext.positionTitle) &&
    Boolean(orgContext.jobTitle)
  );
};

const countIncompleteOrgPlacements = async (prisma, companyId) => {
  const employees = await prisma.employee.findMany({
    where: { companyId, employmentStatus: "ACTIVE" },
    select: { id: true },
  });
  if (employees.length === 0) {
    return { totalActive: 0, incomplete: 0 };
  }
  const orgContextMap = await buildOrgContextMapForEmployees(prisma, {
    companyId,
    employeeIds: employees.map((row) => row.id),
  });
  let incomplete = 0;
  for (const employee of employees) {
    if (!isOrgPlacementComplete(orgContextMap.get(employee.id))) {
      incomplete += 1;
    }
  }
  return { totalActive: employees.length, incomplete };
};

const structureVersionActionCount = async (prisma, companyId) => {
  const [proposed, approved] = await Promise.all([
    prisma.orgStructureVersion.count({
      where: { companyId, status: "PROPOSED" },
    }),
    prisma.orgStructureVersion.count({
      where: { companyId, status: "APPROVED" },
    }),
  ]);
  return {
    proposed,
    approvedPendingPublish: approved,
    inWorkflow: proposed + approved,
  };
};

export const getTenantHomeOverview = async (
  prisma,
  { companyId, userId, asOfDate = new Date() },
) => {
  await assertCompanyAdmin(prisma, userId, companyId);

  const company = await prisma.company.findFirst({
    where: { id: companyId, isActive: true },
    select: {
      id: true,
      name: true,
      homeAlignmentPersonPercent: true,
      homeAlignmentUnitPercent: true,
      homeAlignmentOrganizationPercent: true,
    },
  });
  if (!company) {
    throw createError("شرکت یافت نشد", 404, "COMPANY_NOT_FOUND");
  }

  const viewer = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      username: true,
      person: { select: { firstName: true, lastName: true } },
    },
  });
  const displayName = [viewer?.person?.firstName, viewer?.person?.lastName]
    .filter(Boolean)
    .join(" ")
    .trim() || viewer?.username || "مدیر";

  const activeCycleRow = await findActiveEvaluationCycle(prisma, companyId);

  const [
    placementCounts,
    pendingGoalApprovals,
    structureVersions,
    orgOverview,
    activeJobCount,
    selfAssessmentTotal,
    publishedResultsTotal,
    developmentActionsTotal,
    unreadNotifications,
    actionRequiredNotifications,
    evaluationInsights,
  ] = await Promise.all([
    countIncompleteOrgPlacements(prisma, companyId),
    prisma.evaluationAssignment.count({
      where: adminGoalsApprovalQueueWhere(companyId),
    }),
    structureVersionActionCount(prisma, companyId),
    getOrgStructureOverview(prisma, {
      companyId,
      actorUserId: userId,
      asOfDate,
    }),
    prisma.job.count({
      where: { companyId, status: "ACTIVE" },
    }),
    prisma.evaluationSelfAssessment.count({
      where: {
        companyId,
        status: { in: ["SUBMITTED", "ANALYZED"] },
      },
    }),
    prisma.evaluationResult.count({
      where: { companyId, status: "PUBLISHED" },
    }),
    prisma.evaluationDevelopmentAction.count({
      where: { companyId },
    }),
    prisma.notification.count({
      where: { userId, isRead: false },
    }),
    prisma.notification.count({
      where: buildNotificationListWhere(userId, "action_required"),
    }),
    resolveTenantHomeEvaluationInsights(prisma, { companyId, asOfDate }),
  ]);

  let performanceCycle = null;
  if (activeCycleRow) {
    const overview = await getCycleAssignmentOverview(prisma, {
      companyId,
      cycleId: activeCycleRow.id,
    });
    const assignmentCount = overview.totals.assignmentCount;
    const completed = overview.totals.completed;
    performanceCycle = {
      cycle: mapCycle(activeCycleRow),
      totals: overview.totals,
      operational: overview.operational ?? null,
      progressPercent:
        assignmentCount > 0
          ? Math.round((completed / assignmentCount) * 100)
          : 0,
    };
  }

  const stats = orgOverview.stats ?? {};
  const departmentCount = stats.departmentCount ?? 0;
  const positionCount = stats.positionCount ?? 0;
  const departmentsWithoutManager = stats.departmentsWithoutManagerPosition ?? 0;
  const vacantPositions = stats.vacantPositions ?? 0;

  const dashboardMode = deriveTenantHomeDashboardMode({
    departmentCount,
    positionCount,
    activeJobCount,
    activeEmployees: placementCounts.totalActive,
    incompletePlacements: placementCounts.incomplete,
  });

  const onboardingFocus = buildOnboardingFocusItems({
    departmentCount,
    positionCount,
    activeJobCount,
    incompletePlacements: placementCounts.incomplete,
    activeEmployees: placementCounts.totalActive,
    departmentsWithoutManager,
    vacantPositions,
  });

  const configuredRows = await prisma.$queryRaw`
    SELECT home_management_indicators_configured AS configured
    FROM companies
    WHERE id = ${companyId}::uuid
    LIMIT 1
  `;
  const indicatorsConfigured = Boolean(configuredRows?.[0]?.configured);
  const mapIndicator = (percent) =>
    indicatorsConfigured
      ? { configured: true, percent }
      : { configured: false, percent: null };

  const now = new Date();
  return {
    generatedAt: now.toISOString(),
    dashboardMode,
    onboardingFocus,
    welcome: {
      managerDisplayName: displayName,
      companyName: company.name,
      companyId: company.id,
      dateIso: asOfDate.toISOString().slice(0, 10),
      roleLabelFa: "مدیر شرکت",
    },
    managementIndicators: {
      sectionTitleFa: "شاخص‌های سازمانی",
      sectionSubtitleFa: "نمای کلی اهداف مدیریتی — مقدار از تنظیمات سازمان",
      organization: mapIndicator(company.homeAlignmentOrganizationPercent),
      unit: mapIndicator(company.homeAlignmentUnitPercent),
      person: mapIndicator(company.homeAlignmentPersonPercent),
    },
    actions: {
      incompleteOrgPlacements: placementCounts.incomplete,
      activeEmployees: placementCounts.totalActive,
      pendingGoalApprovals,
      structureVersionsInWorkflow: structureVersions.inWorkflow,
      structureVersionsProposed: structureVersions.proposed,
      notificationsUnread: unreadNotifications,
      notificationsActionRequired: actionRequiredNotifications,
    },
    performanceCycle,
    orgHealth: {
      stats,
      highlights: {
        departmentCount,
        positionCount,
        vacantPositions,
        departmentsWithoutManager,
        departmentsWithVacantManagerSeat:
          stats.departmentsWithVacantManagerSeat ?? 0,
        positionsWithoutJobLink: stats.positionsWithoutJobLink ?? 0,
      },
    },
    evaluationTotals: {
      selfAssessmentsSubmitted: selfAssessmentTotal,
      finalResultsPublished: publishedResultsTotal,
      developmentActionItems: developmentActionsTotal,
      scopeLabel: "کل تاریخ شرکت",
    },
    stoppedEvaluations: evaluationInsights.stoppedEvaluations,
    topManagersByEvaluationCompletion:
      evaluationInsights.topManagersByEvaluationCompletion,
  };
};