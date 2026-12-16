import { createError } from "../../errors/error.js";
import { mapAssignment } from "./evaluation.serialization.js";

const getActorEmployeeId = async (prisma, userId, companyId) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      person: {
        select: {
          employee: { select: { id: true, companyId: true } },
        },
      },
    },
  });
  const employee = user?.person?.employee ?? null;
  if (!employee || employee.companyId !== companyId) {
    return null;
  }
  return employee.id;
};

const phaseOverdue = (assignment, now) => {
  const current = assignment.phases?.find((p) => p.phase === assignment.currentPhase);
  if (!current || current.status !== "OPEN") {
    return false;
  }
  return new Date(current.closesAt) < now;
};

export const listParticipationAssignments = async (
  prisma,
  { companyId, userId, now = new Date() },
) => {
  const employeeId = await getActorEmployeeId(prisma, userId, companyId);
  if (!employeeId) {
    throw createError("کارمند این شرکت یافت نشد", 403, "FORBIDDEN");
  }

  const rows = await prisma.evaluationAssignment.findMany({
    where: {
      companyId,
      status: { in: ["ACTIVE", "PENDING"] },
      OR: [
        { evaluateeEmployeeId: employeeId },
        { evaluatorEmployeeId: employeeId },
      ],
    },
    include: {
      evaluatee: {
        select: {
          id: true,
          employeeCode: true,
          person: { select: { firstName: true, lastName: true } },
        },
      },
      evaluatorEmployee: {
        select: {
          id: true,
          employeeCode: true,
          person: { select: { firstName: true, lastName: true } },
        },
      },
      phases: { orderBy: { phase: "asc" } },
      cycle: true,
    },
    orderBy: { updatedAt: "desc" },
  });

  return rows.map((row) => {
    const mapped = mapAssignment(row);
    const role =
      row.evaluateeEmployeeId === employeeId
        ? "EVALUATEE"
        : row.evaluatorEmployeeId === employeeId
          ? "EVALUATOR"
          : null;
    return {
      ...mapped,
      participationRole: role,
      phaseOverdue: phaseOverdue(row, now),
    };
  });
};