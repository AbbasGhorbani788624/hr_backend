import { assertCompanyAdmin } from "../../middleware/companyAdmin.js";
import { getPaginationMeta } from "../../utils/pagination.js";
import {
  assertActiveCycleForCompany,
  findActiveEvaluationCycle,
} from "../tenant-home/tenant-home-evaluation-cycle.util.js";
import { stoppedAssignmentsWhere } from "../tenant-home/tenant-home-evaluation-insights.service.js";
import { resolveAssignmentFailedPhase } from "./evaluation-participation-phase-display.js";

const personName = (person) =>
  person
    ? `${person.firstName ?? ""} ${person.lastName ?? ""}`.trim() || null
    : null;

const evaluatorDisplayName = (assignment) => {
  if (assignment.evaluatorEmployee?.person) {
    return personName(assignment.evaluatorEmployee.person);
  }
  if (assignment.evaluatorExternal?.displayName) {
    return assignment.evaluatorExternal.displayName;
  }
  return null;
};

export const listStoppedEvaluationAssignments = async (
  prisma,
  {
    companyId,
    userId,
    cycleId: requestedCycleId,
    page = 1,
    pageSize = 10,
  },
) => {
  await assertCompanyAdmin(prisma, userId, companyId);

  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.min(50, Math.max(5, Number(pageSize) || 10));
  const skip = (safePage - 1) * safePageSize;

  let cycle = null;
  if (requestedCycleId) {
    cycle = await assertActiveCycleForCompany(prisma, companyId, requestedCycleId);
    if (!cycle) {
      const owned = await prisma.evaluationCycle.findFirst({
        where: { id: requestedCycleId, companyId },
        select: { id: true },
      });
      if (owned) {
        return {
          cycle: null,
          items: [],
          page: safePage,
          pageSize: safePageSize,
          total: 0,
          totalPages: 0,
        };
      }
    }
  } else {
    cycle = await findActiveEvaluationCycle(prisma, companyId);
  }

  if (!cycle) {
    return {
      cycle: null,
      items: [],
      page: safePage,
      pageSize: safePageSize,
      total: 0,
      totalPages: 0,
    };
  }

  const where = stoppedAssignmentsWhere({ companyId, cycleId: cycle.id });

  const [total, rows] = await prisma.$transaction([
    prisma.evaluationAssignment.count({ where }),
    prisma.evaluationAssignment.findMany({
      where,
      include: {
        cycle: { select: { id: true, name: true, cycleNumber: true } },
        evaluatee: {
          select: {
            person: { select: { firstName: true, lastName: true } },
          },
        },
        evaluatorEmployee: {
          select: {
            person: { select: { firstName: true, lastName: true } },
          },
        },
        evaluatorExternal: { select: { displayName: true } },
      },
      orderBy: [{ closedAt: "desc" }, { updatedAt: "desc" }],
      skip,
      take: safePageSize,
    }),
  ]);

  const pagination = getPaginationMeta(total, safePage, safePageSize);

  return {
    cycle: {
      id: cycle.id,
      name: cycle.name,
      cycleNumber: cycle.cycleNumber,
    },
    items: rows.map((row) => {
      const failedPhase = resolveAssignmentFailedPhase(row);
      return {
        assignmentId: row.id,
        cycleName: row.cycle?.name ?? cycle.name,
        evaluateeName: personName(row.evaluatee?.person) ?? "نامشخص",
        evaluatorName: evaluatorDisplayName(row) ?? "نامشخص",
        stoppedPhase: failedPhase,
        closeReason: row.closeReason ?? null,
        closeReasonDetail: row.closeReasonDetail ?? null,
        closedAt: row.closedAt ? row.closedAt.toISOString() : null,
      };
    }),
    page: pagination.page,
    pageSize: pagination.limit,
    total: pagination.total,
    totalPages: pagination.totalPages,
  };
};