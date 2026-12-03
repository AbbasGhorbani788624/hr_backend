import { PERMISSIONS } from "../../src/modules/rbac/permissions.catalog.js";

/**
 * Stateful Prisma facade for matrix admin-chain inject tests (Phase 8.3).
 * Not a full DB simulation — validates HTTP wiring, auth, and tenant boundaries.
 */
export const createMatrixE2eWorld = ({
  companyId,
  otherCompanyId,
  userId,
  employeeId,
  evaluatorId,
  positionId,
  jobId,
} = {}) => {
  const tenantMembers = new Set([`${userId}:${companyId}`]);
  const companyAdmins = new Set();
  const grants = new Set();

  const world = {
    links: [],
    positionAssignments: [],
    jobAssignments: [],
    cycles: [],
    evalAssignments: [],
    audits: [],
  };

  const allowAllHrPermissions = () => {
    Object.values(PERMISSIONS)
      .filter((code) => code.startsWith("evaluation.") || code.startsWith("position_") || code.startsWith("employees."))
      .forEach((code) => grants.add(code));
    grants.add(PERMISSIONS.POSITIONS_READ);
    grants.add(PERMISSIONS.POSITIONS_WRITE);
    grants.add(PERMISSIONS.POSITION_ASSIGNMENTS_READ);
    grants.add(PERMISSIONS.POSITION_ASSIGNMENTS_WRITE);
    grants.add(PERMISSIONS.EMPLOYEES_READ);
    grants.add(PERMISSIONS.EMPLOYEES_WRITE);
    grants.add(PERMISSIONS.EVALUATION_CYCLES_READ);
    grants.add(PERMISSIONS.EVALUATION_CYCLES_WRITE);
    grants.add(PERMISSIONS.EVALUATION_ASSIGNMENTS_WRITE);
    grants.add(PERMISSIONS.EVALUATION_ASSIGNMENTS_READ);
    grants.add(PERMISSIONS.EVALUATION_SNAPSHOT_CAPTURE);
  };

  const prisma = {
    userCompanyRole: {
      findFirst: async ({ where }) => {
        const key = `${where.userId}:${where.companyId}`;
        if (!tenantMembers.has(key)) {
          return null;
        }
        if (where.role?.is?.code === "COMPANY_ADMIN") {
          return companyAdmins.has(key) ? { id: "admin" } : null;
        }
        return { id: "member" };
      },
    },
    userPositionScope: { findFirst: async () => null },
    rolePermission: {
      findFirst: async ({ where }) =>
        grants.has(where.permission?.code) ? { id: "perm" } : null,
    },
    employee: {
      findFirst: async ({ where }) => {
        if (where.companyId !== companyId) {
          return null;
        }
        const ids = new Set([employeeId, evaluatorId].filter(Boolean));
        return ids.has(where.id) ? { id: where.id } : null;
      },
    },
    position: {
      findFirst: async ({ where }) =>
        where.companyId === companyId && where.id === positionId && where.status === "ACTIVE"
          ? { id: positionId }
          : null,
    },
    job: {
      findFirst: async ({ where }) =>
        where.companyId === companyId && where.id === jobId && where.status === "ACTIVE"
          ? { id: jobId }
          : null,
    },
    positionJobRequirement: {
      findMany: async ({ where }) =>
        world.links.filter(
          (row) =>
            row.companyId === where.companyId &&
            (!where.positionId || row.positionId === where.positionId),
        ),
      create: async ({ data, select }) => {
        const row = { id: crypto.randomUUID(), ...data };
        world.links.push(row);
        return {
          ...row,
          position: { id: positionId, title: "P", positionCode: "POS" },
          job: { id: jobId, title: "J", jobCode: "JOB" },
        };
      },
      updateMany: async () => ({ count: 0 }),
    },
    employeePositionAssignment: {
      findFirst: async ({ where }) =>
        world.positionAssignments.find(
          (row) =>
            row.id === where.id &&
            row.companyId === where.companyId &&
            row.employeeId === where.employeeId,
        ) ?? null,
      update: async ({ where, data }) => {
        const idx = world.positionAssignments.findIndex((row) => row.id === where.id);
        world.positionAssignments[idx] = {
          ...world.positionAssignments[idx],
          ...data,
        };
        const row = world.positionAssignments[idx];
        return {
          ...row,
          position: { id: positionId, title: "P", positionCode: "POS", departmentId: null },
          workDepartment: null,
        };
      },
      findMany: async ({ where }) =>
        world.positionAssignments.filter(
          (row) => row.companyId === where.companyId && row.employeeId === where.employeeId,
        ),
      create: async ({ data, select }) => {
        const row = { id: crypto.randomUUID(), deletedAt: null, ...data };
        world.positionAssignments.push(row);
        return {
          ...row,
          position: { id: positionId, title: "P", positionCode: "POS", departmentId: null },
          workDepartment: null,
        };
      },
      updateMany: async () => ({ count: 0 }),
    },
    employeeJobAssignment: {
      updateMany: async () => ({ count: 0 }),
      findMany: async ({ where }) =>
        world.jobAssignments.filter(
          (row) => row.companyId === where.companyId && row.employeeId === where.employeeId,
        ),
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), ...data };
        world.jobAssignments.push(row);
        return {
          ...row,
          job: { id: jobId, title: "J", jobCode: "JOB" },
        };
      },
    },
    evaluationCycle: {
      findMany: async ({ where }) =>
        world.cycles
          .filter((c) => c.companyId === where.companyId)
          .map((c) => ({
            ...c,
            _count: {
              assignments: world.evalAssignments.filter((a) => a.cycleId === c.id)
                .length,
            },
          })),
      findFirst: async ({ where }) => {
        const c = world.cycles.find(
          (row) => row.id === where.id && row.companyId === where.companyId,
        );
        if (!c) {
          return null;
        }
        return {
          ...c,
          _count: {
            assignments: world.evalAssignments.filter((a) => a.cycleId === c.id)
              .length,
          },
        };
      },
      create: async ({ data, select }) => {
        const row = {
          id: crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          peerSameDepartmentOnly: false,
          peerSameLevelOnly: false,
          isAnonymous: false,
          ...data,
        };
        world.cycles.push(row);
        return row;
      },
      update: async ({ where, data }) => {
        const idx = world.cycles.findIndex((c) => c.id === where.id);
        world.cycles[idx] = { ...world.cycles[idx], ...data };
        return world.cycles[idx];
      },
    },
    evaluationAssignment: {
      count: async ({ where }) =>
        world.evalAssignments.filter(
          (a) =>
            a.companyId === where.companyId &&
            a.cycleId === where.cycleId &&
            where.snapshot?.not === null &&
            a.snapshot != null,
        ).length,
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), snapshot: null, assignedAt: new Date(), ...data };
        world.evalAssignments.push(row);
        return row;
      },
      findFirst: async ({ where }) => {
        const row = world.evalAssignments.find(
          (a) => a.id === where.id && a.companyId === where.companyId,
        );
        if (!row) {
          return null;
        }
        const cycle = world.cycles.find((c) => c.id === row.cycleId);
        return {
          ...row,
          cycle,
          evaluatorEmployeeId: row.evaluatorEmployeeId,
          evaluateeEmployeeId: row.evaluateeEmployeeId,
        };
      },
      update: async ({ where, data }) => {
        const idx = world.evalAssignments.findIndex((a) => a.id === where.id);
        world.evalAssignments[idx] = { ...world.evalAssignments[idx], ...data };
        return world.evalAssignments[idx];
      },
      updateMany: async () => ({ count: world.evalAssignments.length }),
    },
    performanceEvaluationItem: { count: async () => 0 },
    competencyAssessmentItem: { count: async () => 0 },
    auditLog: {
      create: async ({ data }) => {
        world.audits.push(data);
        return data;
      },
    },
    user: { findUnique: async () => ({ person: null }) },
    $queryRaw: async (strings) => {
      const sql = String(strings?.[0] ?? "");
      if (sql.includes("positions")) {
        return [{ id: positionId }];
      }
      return [{ id: employeeId }];
    },
    $transaction: null,
  };

  prisma.$transaction = async (fn) => fn(prisma);

  return {
    prisma,
    world,
    tenantMembers,
    companyAdmins,
    grants,
    allowAllHrPermissions,
    grant: (code) => grants.add(code),
    revokeAll: () => grants.clear(),
  };
};