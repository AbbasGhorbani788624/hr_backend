import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyCompetencyProfileTx,
  effectiveCompetencyLineWhere,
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
      findFirst: async () => ({ id: "run1", status: "PENDING", entityProfileId: "p1" }),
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