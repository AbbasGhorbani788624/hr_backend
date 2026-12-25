import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeAssignmentGoalsLockFingerprint,
  lockPendingGoalsAndComputeFingerprint,
} from "../src/modules/evaluations/evaluation-goal-lock-fingerprint.service.js";

const companyId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const assignmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("computeAssignmentGoalsLockFingerprint hashes locked goal content", async () => {
  const goals = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      sortOrder: 0,
      title: "هدف ۱",
      successCriteria: "معیار ۱",
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      sortOrder: 1,
      title: "هدف ۲",
      successCriteria: "معیار ۲",
    },
  ];
  const tx = {
    evaluationGoal: {
      findMany: async ({ where }) =>
        where.status === "LOCKED" ? goals : [],
    },
    evaluationGoalRevision: {
      findMany: async () => [
        { goalId: goals[0].id, revisionNo: 2 },
        { goalId: goals[1].id, revisionNo: 1 },
      ],
    },
  };
  const fp1 = await computeAssignmentGoalsLockFingerprint(tx, {
    companyId,
    assignmentId,
  });
  assert.equal(typeof fp1, "string");
  assert.equal(fp1.length, 64);
  goals[0].title = "changed";
  const fp2 = await computeAssignmentGoalsLockFingerprint(tx, {
    companyId,
    assignmentId,
  });
  assert.notEqual(fp1, fp2);
});

test("lockPendingGoalsAndComputeFingerprint locks goals before fingerprint", async () => {
  const order = [];
  const lockedGoals = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      sortOrder: 0,
      title: "هدف",
      successCriteria: "معیار",
    },
  ];
  const tx = {
    evaluationGoal: {
      updateMany: async ({ data }) => {
        order.push(`update:${data.status}`);
        return { count: 1 };
      },
      findMany: async ({ where }) => {
        if (where.status === "LOCKED") {
          order.push("find:LOCKED");
          return lockedGoals;
        }
        return [];
      },
      count: async ({ where }) => (where.status === "LOCKED" ? 1 : 0),
    },
    evaluationGoalRevision: {
      findMany: async () => [{ goalId: lockedGoals[0].id, revisionNo: 1 }],
    },
  };
  const result = await lockPendingGoalsAndComputeFingerprint(tx, {
    companyId,
    assignmentId,
  });
  assert.equal(result.lockedGoalCount, 1);
  assert.equal(result.fingerprint.length, 64);
  assert.deepEqual(order, ["update:LOCKED", "find:LOCKED"]);
});

test("lockPendingGoalsAndComputeFingerprint fails when no pending goals", async () => {
  const tx = {
    evaluationGoal: {
      updateMany: async () => ({ count: 0 }),
    },
  };
  await assert.rejects(
    () =>
      lockPendingGoalsAndComputeFingerprint(tx, { companyId, assignmentId }),
    (err) => err.code === "GOALS_NOT_PENDING",
  );
});