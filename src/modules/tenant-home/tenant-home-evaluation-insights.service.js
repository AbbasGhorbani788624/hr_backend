import { resolveDepartmentManager } from "../departments/department-manager.resolver.js";
import { findActiveEvaluationCycle } from "./tenant-home-evaluation-cycle.util.js";
import { rankManagerPerformanceRows } from "./tenant-home-manager-ranking.util.js";

const personName = (person) =>
  person
    ? `${person.firstName ?? ""} ${person.lastName ?? ""}`.trim() || null
    : null;

export const stoppedAssignmentsWhere = ({ companyId, cycleId }) => ({
  companyId,
  cycleId,
  status: "CLOSED",
});

export const countStoppedAssignmentsForCycle = async (prisma, { companyId, cycleId }) => {
  if (!cycleId) {
    return 0;
  }
  return prisma.evaluationAssignment.count({
    where: stoppedAssignmentsWhere({ companyId, cycleId }),
  });
};

/**
 * Top managers: one row per official department manager (deduped by manager employee).
 * Assignments: active cycle, TOP_DOWN, evaluator = resolved manager, not CANCELLED.
 */
export const computeTopManagersByEvaluationCompletion = async (
  prisma,
  { companyId, cycleId, asOfDate = new Date() },
) => {
  if (!cycleId) {
    return [];
  }

  const departments = await prisma.department.findMany({
    where: { companyId, status: "ACTIVE", managerPositionId: { not: null } },
    select: {
      id: true,
      name: true,
      code: true,
      managerPositionId: true,
    },
    orderBy: [{ code: "asc" }, { name: "asc" }],
  });

  if (departments.length === 0) {
    return [];
  }

  const managerByEmployeeId = new Map();

  for (const department of departments) {
    const resolved = await resolveDepartmentManager(prisma, {
      companyId,
      departmentId: department.id,
      managerPositionId: department.managerPositionId,
      asOfDate,
    });
    if (!resolved.managerEmployee?.id || resolved.ambiguous) {
      continue;
    }
    const employeeId = resolved.managerEmployee.id;
    const name = personName(resolved.managerEmployee) ?? "مدیر واحد";

    const existing = managerByEmployeeId.get(employeeId);
    if (existing) {
      if (!existing.departmentNames.includes(department.name)) {
        existing.departmentNames.push(department.name);
      }
      continue;
    }
    managerByEmployeeId.set(employeeId, {
      managerEmployeeId: employeeId,
      managerName: name,
      departmentId: department.id,
      departmentName: department.name,
      departmentNames: [department.name],
    });
  }

  const managerIds = [...managerByEmployeeId.keys()];
  if (managerIds.length === 0) {
    return [];
  }

  const assignments = await prisma.evaluationAssignment.findMany({
    where: {
      companyId,
      cycleId,
      relationship: "TOP_DOWN",
      status: { not: "CANCELLED" },
      evaluatorEmployeeId: { in: managerIds },
    },
    select: {
      id: true,
      status: true,
      evaluatorEmployeeId: true,
    },
  });

  const statsByManager = new Map();
  for (const id of managerIds) {
    statsByManager.set(id, { total: 0, completed: 0, closed: 0 });
  }
  for (const row of assignments) {
    const bucket = statsByManager.get(row.evaluatorEmployeeId);
    if (!bucket) {
      continue;
    }
    bucket.total += 1;
    if (row.status === "COMPLETED") {
      bucket.completed += 1;
    } else if (row.status === "CLOSED") {
      bucket.closed += 1;
    }
  }

  const rankingInput = [];
  for (const [employeeId, meta] of managerByEmployeeId) {
    const stats = statsByManager.get(employeeId) ?? { total: 0, completed: 0, closed: 0 };
    rankingInput.push({
      managerEmployeeId: employeeId,
      managerName: meta.managerName,
      departmentId: meta.departmentId,
      departmentName:
        meta.departmentNames.length > 1
          ? meta.departmentNames.join("، ")
          : meta.departmentName,
      total: stats.total,
      completed: stats.completed,
      closed: stats.closed,
    });
  }

  return rankManagerPerformanceRows(rankingInput);
};

export const resolveTenantHomeEvaluationInsights = async (
  prisma,
  { companyId, asOfDate = new Date() },
) => {
  const activeCycle = await findActiveEvaluationCycle(prisma, companyId);
  const cycleId = activeCycle?.id ?? null;

  const [stoppedCount, topManagers] = await Promise.all([
    countStoppedAssignmentsForCycle(prisma, { companyId, cycleId }),
    computeTopManagersByEvaluationCompletion(prisma, {
      companyId,
      cycleId,
      asOfDate,
    }),
  ]);

  return {
    stoppedEvaluations: {
      count: stoppedCount,
      cycleId,
      cycleName: activeCycle?.name ?? null,
      cycleNumber: activeCycle?.cycleNumber ?? null,
    },
    topManagersByEvaluationCompletion: topManagers,
  };
};