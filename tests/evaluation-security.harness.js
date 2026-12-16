import Fastify from "fastify";
import evaluationRoutes from "../src/modules/evaluations/evaluation.routes.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";

export const COMPANY_A = "11111111-1111-4111-8111-111111111111";
export const COMPANY_B = "99999999-9999-4999-8999-999999999999";
export const CYCLE_A = "22222222-2222-4222-8222-222222222222";
export const ASSIGNMENT_A1 = "33333333-3333-4333-8333-333333333333";
export const ASSIGNMENT_A2 = "44444444-4444-4444-8444-444444444444";
export const EVALUATEE_A1 = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
export const EVALUATOR_A1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const EVALUATOR_A2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export const STRANGER_EMPLOYEE_A = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const companyAdminWhere = (userId, companyId) =>
  `${userId}:${companyId}`;

export const attachEvaluationErrorHandler = (fastify) => {
  fastify.setErrorHandler((error, request, reply) => {
    if (error.statusCode) {
      return reply.code(error.statusCode).send({
        success: false,
        message: error.message,
        code: error.code,
      });
    }
    throw error;
  });
};

export const createEvaluationSecurityPrisma = (state) => {
  const {
    companyAdmins = new Set(),
    tenantUsers = new Set(),
    hrDelegates = new Set(),
    usersById = new Map(),
    assignments = new Map(),
    cycles = new Map(),
  } = state;

  const isCompanyAdminAssignment = (userId, companyId) =>
    companyAdmins.has(companyAdminWhere(userId, companyId));

  const prisma = {
    userCompanyRole: {
      findMany: async ({ where }) => {
        if (where.role?.is?.code === "COMPANY_ADMIN" && where.companyId) {
          return [...companyAdmins]
            .filter((key) => key.endsWith(`:${where.companyId}`))
            .map((key) => ({ userId: key.split(":")[0] }));
        }
        return [];
      },
      findFirst: async ({ where }) => {
        const { userId, companyId } = where;
        const key = companyAdminWhere(userId, companyId);
        const wantsCompanyAdmin = where.role?.is?.code === "COMPANY_ADMIN";

        if (wantsCompanyAdmin) {
          return isCompanyAdminAssignment(userId, companyId)
            ? {
                id: "ucr-admin",
                role: { code: "COMPANY_ADMIN", companyId: null },
              }
            : null;
        }

        if (isCompanyAdminAssignment(userId, companyId)) {
          return {
            id: "ucr-admin",
            role: { code: "COMPANY_ADMIN", companyId: null },
          };
        }
        if (tenantUsers.has(key) || hrDelegates.has(key)) {
          return { id: "ucr-member", role: { code: "EMPLOYEE", companyId: null } };
        }
        return null;
      },
    },
    userPositionScope: { findFirst: async () => null },
    rolePermission: {
      findFirst: async ({ where }) => {
        const permissionCode = where.permission?.code;
        if (!permissionCode) {
          return null;
        }
        const grantTarget = where.role?.userRoles?.some;
        if (!grantTarget) {
          return null;
        }
        const { userId, companyId } = grantTarget;
        const key = companyAdminWhere(userId, companyId);
        if (!hrDelegates.has(key)) {
          return null;
        }
        if (
          permissionCode === PERMISSIONS.EVALUATION_ASSIGNMENTS_READ ||
          permissionCode === PERMISSIONS.EVALUATION_CYCLES_WRITE ||
          permissionCode === PERMISSIONS.EVALUATION_TEMPLATES_WRITE
        ) {
          return { id: "rp-delegate" };
        }
        return null;
      },
    },
    user: {
      findUnique: async ({ where }) => usersById.get(where.id) ?? null,
    },
    evaluationAssignment: {
      findFirst: async ({ where, include }) => {
        const row = assignments.get(where.id);
        if (!row) {
          return null;
        }
        if (where.companyId && where.companyId !== row.companyId) {
          return null;
        }
        if (!include) {
          return { ...row };
        }
        return {
          ...row,
          evaluatee: row.evaluatee ?? null,
          evaluatorEmployee: row.evaluatorEmployee ?? null,
          evaluatorExternal: null,
          phases: row.phases ?? [],
          cycle: row.cycle ?? cycles.get(row.cycleId) ?? null,
        };
      },
      findMany: async ({ where }) => {
        const rows = [...assignments.values()].filter((row) => {
          if (where.companyId && row.companyId !== where.companyId) {
            return false;
          }
          if (where.cycleId && row.cycleId !== where.cycleId) {
            return false;
          }
          if (where.currentPhase && row.currentPhase !== where.currentPhase) {
            return false;
          }
          if (where.cycle) {
            const cycleRow = cycles.get(row.cycleId);
            if (where.cycle.status && cycleRow?.status !== where.cycle.status) {
              return false;
            }
            if (where.cycle.initialEndsAt?.lt) {
              const endsAt = cycleRow?.initialEndsAt;
              if (!endsAt || new Date(endsAt) >= where.cycle.initialEndsAt.lt) {
                return false;
              }
            }
          }
          if (where.id && row.id !== where.id) {
            return false;
          }
          if (where.status?.in && !where.status.in.includes(row.status)) {
            return false;
          }
          if (where.OR) {
            return where.OR.some(
              (clause) =>
                (clause.evaluateeEmployeeId &&
                  clause.evaluateeEmployeeId === row.evaluateeEmployeeId) ||
                (clause.evaluatorEmployeeId &&
                  clause.evaluatorEmployeeId === row.evaluatorEmployeeId),
            );
          }
          return true;
        });
        return rows.map((row) => ({
          ...row,
          phases: row.phases ?? [],
          createdAt: row.createdAt ?? new Date("2026-01-01T00:00:00.000Z"),
          updatedAt: row.updatedAt ?? new Date("2026-01-01T00:00:00.000Z"),
        }));
      },
    },
    evaluationCycle: {
      findFirst: async ({ where }) => {
        if (where.id && cycles.has(where.id)) {
          const cycle = cycles.get(where.id);
          if (where.companyId && cycle.companyId !== where.companyId) {
            return null;
          }
          return cycle;
        }
        return null;
      },
      findMany: async ({ where }) =>
        [...cycles.values()].filter((cycle) => {
          if (where.companyId && cycle.companyId !== where.companyId) {
            return false;
          }
          if (where.status && cycle.status !== where.status) {
            return false;
          }
          return true;
        }),
    },
    evaluationAssignmentPhase: {
      findFirst: async () => null,
      updateMany: async () => ({ count: 0 }),
    },
    evaluationInteraction: {
      findMany: async () => [],
      create: async () => {
        throw new Error("unexpected interaction create in harness");
      },
    },
    evaluationGoal: {
      findMany: async () => [],
      count: async () => 0,
    },
    notification: { create: async (data) => data },
    evaluationSelfAssessment: { findFirst: async () => null },
    evaluationFinalForm: { findFirst: async () => null },
    evaluationResult: { findFirst: async () => null },
    evaluationAnalysisRun: { findMany: async () => [] },
    evaluationAgentReport: { findMany: async () => [] },
    auditLog: { create: async (data) => data },
  };

  prisma.$transaction = async (callback) => callback(prisma);

  return prisma;
};

export const defaultAssignmentA1 = () => ({
  id: ASSIGNMENT_A1,
  companyId: COMPANY_A,
  cycleId: CYCLE_A,
  relationship: "TOP_DOWN",
  status: "ACTIVE",
  currentPhase: "INITIAL",
  evaluateeEmployeeId: EVALUATEE_A1,
  evaluatorEmployeeId: EVALUATOR_A1,
  evaluatorExternalContactId: null,
  phases: [
    {
      phase: "INITIAL",
      status: "OPEN",
      opensAt: new Date("2026-01-01T00:00:00.000Z"),
      closesAt: new Date("2026-12-31T23:59:59.000Z"),
    },
  ],
});

export const defaultAssignmentA2 = () => ({
  id: ASSIGNMENT_A2,
  companyId: COMPANY_A,
  cycleId: CYCLE_A,
  relationship: "PEER",
  status: "ACTIVE",
  currentPhase: "INITIAL",
  evaluateeEmployeeId: STRANGER_EMPLOYEE_A,
  evaluatorEmployeeId: EVALUATOR_A2,
  evaluatorExternalContactId: null,
  phases: [
    {
      phase: "INITIAL",
      status: "OPEN",
      opensAt: new Date("2026-01-01T00:00:00.000Z"),
      closesAt: new Date("2026-12-31T23:59:59.000Z"),
    },
  ],
});

export const buildEvaluationSecurityApp = async (state) => {
  const app = Fastify();
  attachEvaluationErrorHandler(app);
  const prisma = createEvaluationSecurityPrisma(state);
  app.decorate("prisma", prisma);
  app.decorate("authenticate", async (request, reply) => {
    const userId = request.headers["x-test-user"];
    if (!userId) {
      return reply.code(401).send({
        success: false,
        message: "احراز هویت انجام نشد",
        code: "UNAUTHORIZED",
      });
    }
    request.auth = { userId };
  });
  await app.register(evaluationRoutes, { prefix: "/api/companies/:companyId" });
  await app.ready();
  return app;
};

export const seedDefaultCompanies = (state) => {
  state.companyAdmins.add(companyAdminWhere("admin-a", COMPANY_A));
  state.companyAdmins.add(companyAdminWhere("admin-b", COMPANY_B));
  state.tenantUsers.add(companyAdminWhere("employee-a", COMPANY_A));
  state.hrDelegates.add(companyAdminWhere("hr-delegate-a", COMPANY_A));
  state.tenantUsers.add(companyAdminWhere("evaluator-a1", COMPANY_A));
  state.tenantUsers.add(companyAdminWhere("evaluator-a2", COMPANY_A));
  state.tenantUsers.add(companyAdminWhere("evaluatee-a1", COMPANY_A));

  state.usersById.set("evaluator-a1", {
    person: { employee: { id: EVALUATOR_A1, companyId: COMPANY_A } },
  });
  state.usersById.set("evaluator-a2", {
    person: { employee: { id: EVALUATOR_A2, companyId: COMPANY_A } },
  });
  state.usersById.set("evaluatee-a1", {
    person: { employee: { id: EVALUATEE_A1, companyId: COMPANY_A } },
  });
  state.usersById.set("employee-a", {
    person: { employee: { id: STRANGER_EMPLOYEE_A, companyId: COMPANY_A } },
  });
  state.usersById.set("hr-delegate-a", {
    person: { employee: { id: STRANGER_EMPLOYEE_A, companyId: COMPANY_A } },
  });

  state.cycles.set(CYCLE_A, {
    id: CYCLE_A,
    companyId: COMPANY_A,
    status: "DRAFT",
    cycleNumber: 1,
    name: "Cycle A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  });
  state.assignments.set(ASSIGNMENT_A1, defaultAssignmentA1());
  state.assignments.set(ASSIGNMENT_A2, defaultAssignmentA2());
};

export const injectEval = (app, { userId, companyId, method, url, payload }) =>
  app.inject({
    method,
    url,
    headers: userId ? { "x-test-user": userId } : {},
    ...(payload !== undefined ? { payload } : {}),
  }).then((response) => ({ response, companyId }));