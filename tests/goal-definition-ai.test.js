import { test } from "node:test";
import assert from "node:assert/strict";
import { generateGoalDefinitionsPreview } from "../src/modules/goal-definitions/goal-definition-ai.service.js";

test("generateGoalDefinitionsPreview rejects non position/job scope", async () => {
  const prisma = {};
  await assert.rejects(
    () =>
      generateGoalDefinitionsPreview(prisma, {
        companyId: "00000000-0000-4000-8000-000000000001",
        scope: "COMPANY",
        ownerId: "00000000-0000-4000-8000-000000000002",
        actorUserId: "user",
      }),
    (error) => error.code === "GOAL_AI_SCOPE_FORBIDDEN",
  );
});