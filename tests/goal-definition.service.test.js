import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createGoalAlignment,
  createGoalDefinition,
  linkOperationalGoalToDefinition,
} from "../src/modules/goal-definitions/goal-definition.service.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const profileId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";

const authStubs = () => ({
  userCompanyRole: {
    findFirst: async () => ({ id: "role", role: { code: "COMPANY_ADMIN" } }),
  },
  userPositionScope: { findFirst: async () => null },
  position: { findFirst: async () => null },
  user: { findUnique: async () => null },
});

test("createGoalDefinition requires writable profile", async () => {
  const prisma = {
    ...authStubs(),
    entityProfile: {
      findFirst: async () => ({
        id: profileId,
        companyId,
        contentSource: "MANAGER",
        status: "ACTIVE",
        scope: "COMPANY",
        sections: [{ sectionType: "PERFORMANCE" }],
      }),
    },
    performanceGoalDefinition: {
      create: async () => {
        throw new Error("should not create");
      },
    },
  };

  await assert.rejects(
    () =>
      createGoalDefinition(prisma, {
        companyId,
        profileId,
        title: "هدف",
        source: "MANAGER",
        createdById: userId,
        actorUserId: userId,
      }),
    (error) => error.code === "ENTITY_PROFILE_NOT_WRITABLE",
  );
});

test("createGoalAlignment rejects cycle in service layer", async () => {
  const defA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const defB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const defC = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

  const prisma = {
    ...authStubs(),
    entityProfile: {
      findFirst: async () => ({
        id: profileId,
        companyId,
        contentSource: "MANAGER",
        status: "DRAFT",
        scope: "COMPANY",
        sections: [{ sectionType: "PERFORMANCE" }],
      }),
    },
    performanceGoalDefinition: {
      findFirst: async ({ where }) => {
        if ([defA, defB, defC].includes(where.id)) {
          return { id: where.id, companyId, profileId, status: "DRAFT" };
        }
        return null;
      },
    },
    goalAlignment: {
      findMany: async () => [
        { fromDefinitionId: defB, toDefinitionId: defC },
        { fromDefinitionId: defC, toDefinitionId: defA },
      ],
      create: async () => {
        throw new Error("should not create");
      },
    },
  };

  await assert.rejects(
    () =>
      createGoalAlignment(prisma, {
        companyId,
        fromDefinitionId: defA,
        toDefinitionId: defB,
        alignmentType: "VERTICAL",
        createdById: userId,
        actorUserId: userId,
      }),
    (error) => error.code === "GOAL_ALIGNMENT_CYCLE",
  );
});

test("linkOperationalGoalToDefinition stores snapshot", async () => {
  const goalId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const definitionId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

  const definition = {
    id: definitionId,
    companyId,
    profileId,
    title: "هدف سازمانی",
    description: null,
    measurementMethod: null,
    targetValue: null,
    unit: null,
    weight: null,
    priority: null,
    source: "MANAGER",
    status: "ACTIVE",
  };

  let capturedSnapshot = null;

  const prisma = {
    ...authStubs(),
    entityProfile: {
      findFirst: async () => ({
        id: profileId,
        companyId,
        contentSource: "MANAGER",
        status: "ACTIVE",
        scope: "JOB",
        sections: [{ sectionType: "PERFORMANCE" }],
      }),
    },
    performanceGoal: {
      findFirst: async () => ({
        id: goalId,
        companyId,
        goalDefinitionId: null,
      }),
      update: async ({ data }) => {
        capturedSnapshot = data.definitionSnapshot;
        return {
          id: goalId,
          companyId,
          goalDefinitionId: data.goalDefinitionId,
          definitionSnapshot: data.definitionSnapshot,
        };
      },
    },
    performanceGoalDefinition: {
      findFirst: async () => definition,
    },
  };

  const result = await linkOperationalGoalToDefinition(prisma, {
    companyId,
    performanceGoalId: goalId,
    goalDefinitionId: definitionId,
    actorUserId: userId,
  });

  assert.equal(result.goalDefinitionId, definitionId);
  assert.equal(capturedSnapshot.title, "هدف سازمانی");
});