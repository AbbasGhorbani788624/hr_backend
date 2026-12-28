import { assertCompanyAdmin } from "../../middleware/companyAdmin.js";
import { mapCycle } from "./evaluation.serialization.js";

const personName = (person) =>
  person
    ? `${person.firstName ?? ""} ${person.lastName ?? ""}`.trim() || null
    : null;

export const getParticipationAdminGoalApprovalHistory = async (
  prisma,
  {
    companyId,
    userId,
    search = "",
    page = 1,
    pageSize = 10,
  },
) => {
  await assertCompanyAdmin(prisma, userId, companyId);

  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.min(50, Math.max(5, Number(pageSize) || 10));
  const skip = (safePage - 1) * safePageSize;
  const query = typeof search === "string" ? search.trim() : "";

  const baseWhere = {
    companyId,
    companyAdminGoalsApprovedAt: { not: null },
    companyAdminGoalsApprovedByUserId: userId,
  };

  const searchWhere = query
    ? {
        AND: [
          baseWhere,
          {
            OR: [
              {
                evaluatee: {
                  person: {
                    firstName: { contains: query, mode: "insensitive" },
                  },
                },
              },
              {
                evaluatee: {
                  person: {
                    lastName: { contains: query, mode: "insensitive" },
                  },
                },
              },
              {
                cycle: {
                  name: { contains: query, mode: "insensitive" },
                },
              },
            ],
          },
        ],
      }
    : baseWhere;

  const [total, rows] = await prisma.$transaction([
    prisma.evaluationAssignment.count({ where: searchWhere }),
    prisma.evaluationAssignment.findMany({
      where: searchWhere,
      include: {
        evaluatee: {
          select: {
            id: true,
            person: { select: { firstName: true, lastName: true } },
          },
        },
        cycle: true,
        goals: {
          select: {
            id: true,
            title: true,
            sortOrder: true,
            status: true,
            successCriteria: true,
          },
          orderBy: { sortOrder: "asc" },
        },
      },
      orderBy: { companyAdminGoalsApprovedAt: "desc" },
      skip,
      take: safePageSize,
    }),
  ]);

  return {
    page: safePage,
    pageSize: safePageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safePageSize)),
    items: rows.map((row) => ({
      assignmentId: row.id,
      evaluateeName: personName(row.evaluatee?.person) ?? "ارزیابی‌شونده",
      cycle: row.cycle ? mapCycle(row.cycle) : null,
      cycleName: row.cycle?.name ?? "دوره مدیریت عملکرد",
      approvedAt: row.companyAdminGoalsApprovedAt.toISOString(),
      goalCount: row.goals.length,
      goals: row.goals.map((goal) => ({
        id: goal.id,
        sortOrder: goal.sortOrder,
        title: goal.title,
        status: goal.status,
        successCriteria: goal.successCriteria,
      })),
    })),
  };
};