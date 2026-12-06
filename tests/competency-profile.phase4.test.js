import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyCompetencyProfileTx,
  effectiveCompetencyLineWhere,
  replaceCompetencyLinesForProfile,
  replaceDraftJunctionLines,
} from "../src/modules/entity-profile/competency-profile.service.js";

test("effectiveCompetencyLineWhere limits to ACTIVE profile or legacy null profile", () => {
  const where = effectiveCompetencyLineWhere({
    companyId: "c1",
    jobId: "j1",
  });
  assert.equal(where.status, "ACTIVE");
  assert.equal(where.OR.length, 2);
});

test("replaceDraftJunctionLines rejects duplicate competency in one profile", async () => {
  const profile = {
    id: "p1",
    companyId: "c1",
    scope: "JOB",
    contentSource: "AI",
    jobId: "j1",
    status: "DRAFT",
    sections: [{ sectionType: "COMPETENCY", status: "DRAFT" }],
  };
  const tx = {
    jobCompetency: {
      deleteMany: async () => ({}),
      createMany: async () => ({}),
      findMany: async () => [],
    },
  };

  await assert.rejects(
    () =>
      replaceDraftJunctionLines(tx, {
        companyId: "c1",
        profile,
        lines: [
          { competencyId: "cmp1", requiredLevelId: "lvl1" },
          { competencyId: "cmp1", requiredLevelId: "lvl2" },
        ],
      }),
    { code: "DUPLICATE_COMPETENCY_IN_PROFILE" },
  );
});

test("applyCompetencyProfileTx rolls back when AiRun is not approved", async () => {
  let applied = false;
  const tx = {
    entityProfile: {
      findFirst: async () => ({
        id: "p1",
        companyId: "c1",
        scope: "JOB",
        contentSource: "AI",
        jobId: "j1",
        status: "DRAFT",
        sections: [{ sectionType: "COMPETENCY", status: "DRAFT" }],
      }),
      updateMany: async () => {
        applied = true;
        return { count: 0 };
      },
      update: async () => {
        throw new Error("should not reach update");
      },
    },
    aiRun: {
      findFirst: async () => ({
        id: "run1",
        status: "PENDING",
        entityProfileId: "p1",
        scope: "JOB",
        jobId: "j1",
        departmentId: null,
        positionId: null,
        employeeId: null,
        targetSection: "COMPETENCY",
      }),
    },
  };

  await assert.rejects(
    () =>
      applyCompetencyProfileTx(tx, {
        companyId: "c1",
        profileId: "p1",
        approvedById: "u1",
        aiRunId: "run1",
        actorUserId: "u1",
        skipAuth: true,
      }),
    { code: "AI_RUN_NOT_APPROVED" },
  );
  assert.equal(applied, false);
});

test("manager activation only supersedes manager competency lines", async () => {
  const updates = [];
  const tx = {
    entityProfile: {
      findFirst: async () => ({
        id: "manager-profile",
        companyId: "c1",
        scope: "JOB",
        contentSource: "MANAGER",
        jobId: "j1",
        status: "DRAFT",
        sections: [{ sectionType: "COMPETENCY", status: "DRAFT" }],
      }),
      updateMany: async (args) => {
        updates.push({ model: "profile", ...args });
        return { count: 0 };
      },
      update: async ({ data }) => ({ id: "manager-profile", ...data }),
    },
    entityProfileSection: {
      updateMany: async () => ({ count: 0 }),
    },
    jobCompetency: {
      updateMany: async (args) => {
        updates.push({ model: "line", ...args });
        return { count: 0 };
      },
    },
  };

  await applyCompetencyProfileTx(tx, {
    companyId: "c1",
    profileId: "manager-profile",
    approvedById: "admin",
    actorUserId: "admin",
    skipAuth: true,
  });

  const profileUpdate = updates.find((update) => update.model === "profile");
  assert.equal(profileUpdate.where.contentSource, "MANAGER");
  const lineUpdates = updates.filter((update) => update.model === "line");
  assert.equal(lineUpdates.length, 2);
  assert.ok(lineUpdates.every((update) => update.where.source === "MANAGER"));
});

test("manager competency API refuses an AI-owned profile", async () => {
  const prisma = {
    entityProfile: {
      findFirst: async () => ({
        id: "ai-profile",
        companyId: "c1",
        scope: "JOB",
        contentSource: "AI",
        jobId: "j1",
      }),
    },
  };

  await assert.rejects(
    () =>
      replaceCompetencyLinesForProfile(prisma, {
        companyId: "c1",
        profileId: "ai-profile",
        lines: [],
        actorUserId: "admin",
      }),
    { code: "COMPETENCY_SOURCE_MUTATION_FORBIDDEN" },
  );
});