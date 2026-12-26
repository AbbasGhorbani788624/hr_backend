import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isInitialPhaseOpenByClosesAt,
} from "../src/modules/evaluations/evaluation-participation.authorization.js";
import { replaceDraftGoalsForAssignment } from "../src/modules/evaluations/evaluation-goal.service.js";
import { submitGoalsForAgreement } from "../src/modules/evaluations/evaluation-goal-agreement.service.js";
import { approveGoalsAsCompanyAdmin } from "../src/modules/evaluations/evaluation-goal-agreement.service.js";
import { listAssignmentGoals } from "../src/modules/evaluations/evaluation-goal.service.js";
import { getAssignmentGoalAgreementStatus } from "../src/modules/evaluations/evaluation-goal-status.service.js";

const companyId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const assignmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "uuuuuuuu-uuuu-4uuu-8uuu-uuuuuuuuuuuu";
const closesAt = new Date("2026-06-01T12:00:00.000Z");

const initialAssignment = (overrides = {}) => ({
  id: assignmentId,
  companyId,
  status: "ACTIVE",
  currentPhase: "INITIAL",
  evaluatorEmployeeId: "emp-evaluator",
  evaluateeEmployeeId: "emp-evaluatee",
  companyAdminGoalsApprovedAt: null,
  evaluatorGoalsApprovedAt: null,
  evaluateeGoalsApprovedAt: null,
  goalsSubmittedForAgreementAt: new Date("2026-05-01"),
  phases: [
    {
      phase: "INITIAL",
      status: "OPEN",
      opensAt: new Date("2026-01-01"),
      closesAt,
    },
  ],
  cycle: { status: "ACTIVE", name: "دوره" },
  ...overrides,
});

test("isInitialPhaseOpenByClosesAt is true strictly before closesAt", () => {
  assert.equal(
    isInitialPhaseOpenByClosesAt(
      initialAssignment(),
      new Date("2026-06-01T11:59:59.999Z"),
    ),
    true,
  );
});

test("isInitialPhaseOpenByClosesAt is false at closesAt and after", () => {
  assert.equal(
    isInitialPhaseOpenByClosesAt(initialAssignment(), closesAt),
    false,
  );
  assert.equal(
    isInitialPhaseOpenByClosesAt(
      initialAssignment(),
      new Date("2026-06-01T12:00:01.000Z"),
    ),
    false,
  );
});

test("replaceDraftGoalsForAssignment rejects at closesAt without mutating", async () => {
  let txRan = false;
  const prisma = {
    evaluationAssignment: { findFirst: async () => initialAssignment() },
    user: {
      findUnique: async () => ({
        person: { employee: { id: "emp-evaluator", companyId } },
      }),
    },
    evaluationGoal: { findMany: async () => [] },
    $transaction: async () => {
      txRan = true;
    },
  };
  try {
    await replaceDraftGoalsForAssignment(prisma, {
      companyId,
      assignmentId,
      userId,
      goalsInput: [{ title: "a", successCriteria: "b", ratingScale: { min: 1, max: 5 } }],
      now: closesAt,
    });
    assert.fail("expected INITIAL_PHASE_CLOSED");
  } catch (error) {
    assert.equal(error.code, "INITIAL_PHASE_CLOSED");
  }
  assert.equal(txRan, false);
});

test("submitGoalsForAgreement rejects after closesAt", async () => {
  const prisma = {
    evaluationAssignment: { findFirst: async () => initialAssignment() },
    user: {
      findUnique: async () => ({
        person: { employee: { id: "emp-evaluator", companyId } },
      }),
    },
    evaluationGoal: {
      findMany: async () => [{ id: "g1", status: "DRAFT" }],
      count: async () => 0,
    },
  };
  try {
    await submitGoalsForAgreement(prisma, {
      companyId,
      assignmentId,
      userId,
      now: closesAt,
    });
    assert.fail("expected INITIAL_PHASE_CLOSED");
  } catch (error) {
    assert.equal(error.code, "INITIAL_PHASE_CLOSED");
  }
});

test("approveGoalsAsCompanyAdmin rejects after closesAt", async () => {
  let updated = false;
  const prisma = {
    evaluationAssignment: { findFirst: async () => initialAssignment() },
    userCompanyRole: { findFirst: async () => ({ id: "role-1" }) },
    evaluationGoal: { count: async () => 1 },
    $transaction: async () => {
      updated = true;
    },
  };
  try {
    await approveGoalsAsCompanyAdmin(prisma, {
      companyId,
      assignmentId,
      userId,
      now: closesAt,
    });
    assert.fail("expected INITIAL_PHASE_CLOSED");
  } catch (error) {
    assert.equal(error.code, "INITIAL_PHASE_CLOSED");
  }
  assert.equal(updated, false);
});

test("listAssignmentGoals and agreement status remain read-only after deadline", async () => {
  const prisma = {
    evaluationGoal: {
      findMany: async () => [
        {
          id: "g1",
          companyId,
          assignmentId,
          title: "t",
          successCriteria: "s",
          ratingScale: { min: 1, max: 5 },
          status: "DRAFT",
          sortOrder: 0,
          revisions: [],
        },
      ],
      groupBy: async () => [{ status: "DRAFT", _count: 1 }],
    },
    evaluationGoalRevision: { count: async () => 1 },
    evaluationAssignment: {
      findFirst: async () => initialAssignment(),
    },
  };
  const goals = await listAssignmentGoals(prisma, { companyId, assignmentId });
  assert.equal(goals.length, 1);
  const status = await getAssignmentGoalAgreementStatus(prisma, {
    companyId,
    assignmentId,
  });
  assert.ok(status);
});