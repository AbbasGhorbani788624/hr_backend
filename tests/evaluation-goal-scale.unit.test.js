import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeRatingScale } from "../src/modules/evaluations/evaluation-goal-scale.validation.js";
import { assertGoalNotLockedForPatch } from "../src/modules/evaluations/evaluation-goal.service.js";

const fiveLevels = () => ({
  levels: [1, 2, 3, 4, 5].map((score) => ({
    score,
    label: `سطح ${score}`,
    description: `شرح سطح ${score}`,
  })),
});

test("normalizeRatingScale accepts exactly five levels", () => {
  const scale = normalizeRatingScale(fiveLevels());
  assert.equal(scale.levels.length, 5);
  assert.equal(scale.levels[0].score, 1);
});

test("assertGoalNotLockedForPatch rejects locked goals", async () => {
  const prisma = {
    evaluationGoal: {
      findFirst: async () => ({
        id: "g1",
        companyId: "c1",
        status: "LOCKED",
      }),
    },
  };

  await assert.rejects(
    () => assertGoalNotLockedForPatch(prisma, { companyId: "c1", goalId: "g1" }),
    (error) => error.code === "GOAL_LOCKED" && error.statusCode === 409,
  );
});