import assert from "node:assert/strict";
import { test } from "node:test";
import {
  approveGoalDefinition,
  createGoalDefinition,
  linkOperationalGoalToDefinition,
  updateGoalDefinition,
} from "../src/modules/goal-definitions/goal-definition.service.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const profileId = "22222222-2222-4222-8222-222222222222";
const adminId = "33333333-3333-4333-8333-333333333333";
const employeeUserId = "44444444-4444-4444-8444-444444444444";
const employeeId = "55555555-5555-4555-8555-555555555555";

const performanceProfile = (overrides = {}) => ({
  id: profileId,
  companyId,
  contentSource: "MANAGER",
  status: "DRAFT",
  scope: "EMPLOYEE",
  departmentId: null,
  positionId: null,
  jobId: null,
  employeeId,
  sections: [{ sectionType: "PERFORMANCE" }, { sectionType: "COMPETENCY" }],
  ...overrides,
});

const authPrisma = (profile, options = {}) => {
  const definitions = [];
  const goals = [];

  return {
    entityProfile: {
      findFirst: async () => profile,
    },
    performanceGoalDefinition: {
      findFirst: async ({ where }) =>
        definitions.find(
          (row) => row.id === where.id && row.companyId === where.companyId,
        ) ?? null,
      create: async ({ data }) => {
        const row = { id: "def-1", ...data };
        definitions.push(row);
        return row;
      },
      update: async ({ data, where }) => {
        const row = definitions.find((item) => item.id === where.id);
        Object.assign(row, data);
        return row;
      },
    },
    userCompanyRole: {
      findFirst: async ({ where }) => {
        if (where.role?.is?.code?.in) {
          const code = options.roleCode ?? "COMPANY_ADMIN";
          return { id: "role", role: { code } };
        }
        return options.tenant === false ? null : { id: "role" };
      },
    },
    userPositionScope: {
      findFirst: async () => (options.tenant === false ? null : null),
    },
    position: { findFirst: async () => null },
    user: {
      findUnique: async ({ where }) => {
        if (where.id === employeeUserId) {
          return {
            person: { employee: { id: employeeId, companyId } },
          };
        }
        return null;
      },
    },
    performanceGoal: {
      findFirst: async () =>
        goals[0] ?? {
          id: "goal-1",
          companyId,
          goalDefinitionId: null,
          definitionSnapshot: { title: "قدیم", capturedAt: "2020-01-01" },
        },
      update: async ({ data }) => {
        Object.assign(goals[0] ?? {}, data);
        return goals[0] ?? data;
      },
    },
    goalAlignment: { count: async () => 0 },
  };
};

test("employee cannot patch own AI definition in ACTIVE status", async () => {
  const prisma = authPrisma(performanceProfile());

  const definition = {
    id: "def-1",
    companyId,
    profileId,
    status: "PENDING_APPROVAL",
    source: "AI",
    title: "هدف",
  };

  prisma.performanceGoalDefinition.findFirst = async () => definition;
  prisma.entityProfile.findFirst = async () => performanceProfile();

  await assert.rejects(
    () =>
      updateGoalDefinition(prisma, {
        companyId,
        id: "def-1",
        patch: { title: "تغییر" },
        actorUserId: employeeUserId,
      }),
    (error) => error.code === "EMPLOYEE_AI_GOAL_MUTATION_FORBIDDEN",
  );
});

test("employee AI guard blocks subject employee even with company admin role", async () => {
  const prisma = authPrisma(performanceProfile());
  const definition = {
    id: "def-1",
    companyId,
    profileId,
    status: "PENDING_APPROVAL",
    source: "AI",
    title: "هدف",
  };
  prisma.performanceGoalDefinition.findFirst = async () => definition;

  await assert.rejects(
    () =>
      updateGoalDefinition(prisma, {
        companyId,
        id: "def-1",
        patch: { title: "تغییر" },
        actorUserId: employeeUserId,
      }),
    (error) => error.code === "EMPLOYEE_AI_GOAL_MUTATION_FORBIDDEN",
  );
});

test("approve on SUPERSEDED profile is rejected", async () => {
  const prisma = authPrisma(performanceProfile({ status: "SUPERSEDED" }));
  prisma.performanceGoalDefinition.findFirst = async () => ({
    id: "def-1",
    companyId,
    profileId,
    status: "DRAFT",
    source: "MANAGER",
  });

  await assert.rejects(
    () =>
      approveGoalDefinition(prisma, {
        companyId,
        id: "def-1",
        approvedById: adminId,
        actorUserId: adminId,
      }),
    (error) => error.code === "ENTITY_PROFILE_FROZEN",
  );
});

test("create requires PERFORMANCE section", async () => {
  const prisma = authPrisma({
    ...performanceProfile(),
    sections: [{ sectionType: "COMPETENCY" }],
  });

  await assert.rejects(
    () =>
      createGoalDefinition(prisma, {
        companyId,
        profileId,
        title: "هدف",
        source: "MANAGER",
        createdById: adminId,
        actorUserId: adminId,
      }),
    (error) => error.code === "ENTITY_PROFILE_PERFORMANCE_SECTION_REQUIRED",
  );
});

test("link operational goal rejects non-ACTIVE definition", async () => {
  const prisma = authPrisma(performanceProfile({ status: "ACTIVE" }));
  prisma.performanceGoalDefinition.findFirst = async () => ({
    id: "def-1",
    companyId,
    profileId,
    status: "DRAFT",
    source: "MANAGER",
    title: "x",
  });

  await assert.rejects(
    () =>
      linkOperationalGoalToDefinition(prisma, {
        companyId,
        performanceGoalId: "goal-1",
        goalDefinitionId: "def-1",
        actorUserId: adminId,
      }),
    (error) => error.code === "GOAL_DEFINITION_NOT_ACTIVE",
  );
});

test("snapshot on operational goal is not auto-updated by definition service", async () => {
  const originalSnapshot = { title: "قدیم", capturedAt: "2020-01-01" };
  const prisma = authPrisma(performanceProfile({ status: "ACTIVE" }));
  prisma.performanceGoal.findFirst = async () => ({
    id: "goal-1",
    companyId,
    definitionSnapshot: originalSnapshot,
  });

  const result = await linkOperationalGoalToDefinition(prisma, {
    companyId,
    performanceGoalId: "goal-1",
    goalDefinitionId: null,
    actorUserId: adminId,
  });

  assert.equal(result.definitionSnapshot, null);
});