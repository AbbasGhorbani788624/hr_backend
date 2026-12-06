import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cancelEvaluationCycle,
  patchEvaluationCycle,
} from "../src/modules/evaluations/evaluation-cycle.service.js";
import {
  cancelEvaluationAssignment,
  patchEvaluationAssignment,
} from "../src/modules/evaluations/evaluation-assignment.service.js";
import {
  assertStatusTransition,
  assertPatchFieldsForCycleStatus,
} from "../src/modules/evaluations/evaluation-cycle.validation.js";
import {
  assertAssignmentHasNoRecordedResults,
  assertAssignmentPatchAllowed,
} from "../src/modules/evaluations/evaluation-assignment.validation.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const companyId = "11111111-1111-4111-8111-111111111111";
const cycleId = "33333333-3333-4333-8333-333333333333";
const assignmentId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

test("assertStatusTransition blocks COMPLETED to ACTIVE", () => {
  assert.throws(
    () => assertStatusTransition("COMPLETED", "ACTIVE"),
    (error) => error.code === "EVALUATION_CYCLE_STATUS_TRANSITION_FORBIDDEN",
  );
});

test("assertPatchFieldsForCycleStatus locks structural fields when snapshots exist", () => {
  assert.throws(
    () =>
      assertPatchFieldsForCycleStatus(
        "DRAFT",
        { startDate: "2024-02-01" },
        { hasSnapshotAssignment: true },
      ),
    (error) => error.code === "EVALUATION_CYCLE_PATCH_SNAPSHOT_LOCKED",
  );
});

test("assertAssignmentPatchAllowed allows weight after snapshot", () => {
  assert.doesNotThrow(() =>
    assertAssignmentPatchAllowed(
      {
        id: assignmentId,
        status: "PENDING",
        snapshot: { schemaVersion: 1, profileResolution: {} },
      },
      { weight: 1 },
    ),
  );
});

test("assignment result guard queries schema assignmentId fields", async () => {
  const filters = [];
  const tx = {
    performanceEvaluationItem: {
      count: async ({ where }) => {
        filters.push(where);
        return 0;
      },
    },
    competencyAssessmentItem: {
      count: async ({ where }) => {
        filters.push(where);
        return 0;
      },
    },
  };

  await assertAssignmentHasNoRecordedResults(tx, assignmentId);

  assert.deepEqual(filters, [{ assignmentId }, { assignmentId }]);
});

test("patchEvaluationCycle writes audit", async () => {
  const audits = [];
  const current = {
    id: cycleId,
    companyId,
    name: "Q1",
    description: null,
    evaluationCategory: "PERFORMANCE",
    periodType: "ANNUAL",
    startDate: new Date("2024-01-01"),
    endDate: new Date("2024-12-31"),
    evaluationStart: new Date("2024-01-01"),
    evaluationEnd: new Date("2024-12-31"),
    status: "DRAFT",
    allowTopDown: false,
    allowBottomUp: false,
    allowPeer: false,
    allowSelf: true,
    peerSelectionMode: null,
    peerMaxCount: null,
    peerSameDepartmentOnly: false,
    peerSameLevelOnly: false,
    isAnonymous: false,
    createdById: userId,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const tx = {
    evaluationCycle: {
      findFirst: async () => current,
      update: async ({ data }) => ({ ...current, ...data }),
    },
    evaluationAssignment: { count: async () => 0 },
    auditLog: {
      create: async ({ data }) => {
        audits.push(data);
        return data;
      },
    },
  };

  const prisma = { $transaction: async (fn) => fn(tx) };

  await patchEvaluationCycle(prisma, {
    companyId,
    cycleId,
    userId,
    patch: { name: "Q1 updated", status: "SCHEDULED" },
  });

  assert.equal(audits[0].action, "EVALUATION_CYCLE_UPDATED");
});

test("cancelEvaluationCycle preserves history and cancels open assignments", async () => {
  const audits = [];
  let updateManyArgs = null;
  const current = {
    id: cycleId,
    companyId,
    name: "Q1",
    status: "ACTIVE",
    startDate: new Date("2024-01-01"),
    endDate: new Date("2024-12-31"),
    evaluationStart: new Date("2024-01-01"),
    evaluationEnd: new Date("2024-12-31"),
    description: null,
    evaluationCategory: "PERFORMANCE",
    periodType: "ANNUAL",
    allowTopDown: false,
    allowBottomUp: false,
    allowPeer: false,
    allowSelf: true,
    peerSelectionMode: null,
    peerMaxCount: null,
    peerSameDepartmentOnly: false,
    peerSameLevelOnly: false,
    isAnonymous: false,
    createdById: userId,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const tx = {
    evaluationCycle: {
      findFirst: async () => current,
      update: async () => ({ ...current, status: "CANCELLED" }),
    },
    evaluationAssignment: {
      updateMany: async (args) => {
        updateManyArgs = args;
        return { count: 2 };
      },
    },
    auditLog: { create: async ({ data }) => audits.push(data) },
  };

  const prisma = { $transaction: async (fn) => fn(tx) };

  const result = await cancelEvaluationCycle(prisma, {
    companyId,
    cycleId,
    userId,
    reason: "test",
  });

  assert.equal(result.status, "CANCELLED");
  assert.equal(result.cancelledAssignmentCount, 2);
  assert.equal(updateManyArgs.data.status, "CANCELLED");
  assert.equal(audits[0].action, "EVALUATION_CYCLE_CANCELLED");
});

test("cancelEvaluationAssignment blocked for SUBMITTED", async () => {
  const tx = {
    evaluationAssignment: {
      findFirst: async () => ({
        id: assignmentId,
        companyId,
        status: "SUBMITTED",
        snapshot: null,
        weight: null,
      }),
    },
    performanceEvaluationItem: { count: async () => 0 },
    competencyAssessmentItem: { count: async () => 0 },
  };

  const prisma = { $transaction: async (fn) => fn(tx) };

  await assert.rejects(
    () =>
      cancelEvaluationAssignment(prisma, {
        companyId,
        assignmentId,
        userId,
      }),
    (error) => error.code === "EVALUATION_ASSIGNMENT_CANCEL_FORBIDDEN",
  );
});

test("patchEvaluationAssignment requires results check", async () => {
  const tx = {
    evaluationAssignment: {
      findFirst: async () => ({
        id: assignmentId,
        companyId,
        status: "PENDING",
        snapshot: null,
        weight: null,
      }),
      update: async () => ({
        id: assignmentId,
        status: "IN_PROGRESS",
        weight: 2,
      }),
    },
    performanceEvaluationItem: { count: async () => 1 },
    competencyAssessmentItem: { count: async () => 0 },
    auditLog: { create: async () => ({}) },
  };

  const prisma = { $transaction: async (fn) => fn(tx) };

  await assert.rejects(
    () =>
      patchEvaluationAssignment(prisma, {
        companyId,
        assignmentId,
        userId,
        patch: { status: "IN_PROGRESS" },
      }),
    (error) => error.code === "EVALUATION_ASSIGNMENT_HAS_RESULTS",
  );
});