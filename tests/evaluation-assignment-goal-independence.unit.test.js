import assert from "node:assert/strict";
import { test } from "node:test";
import { pickPrimaryGoalAssignmentId } from "../src/modules/evaluations/evaluation-cycle-participant-primary.js";
import { mapAssignment } from "../src/modules/evaluations/evaluation.serialization.js";

test("mapAssignment exposes per-assignment goal agreement fields independently", () => {
  const a1 = mapAssignment({
    id: "asg-1",
    companyId: "c1",
    cycleId: "cy1",
    cycleParticipantId: "p1",
    relationship: "TOP_DOWN",
    status: "ACTIVE",
    evaluateeEmployeeId: "ev1",
    evaluatorEmployeeId: "er1",
    goalsWorkflowStatus: "LOCKED",
    goalsSubmittedForAgreementAt: new Date("2024-02-01"),
    evaluatorGoalsApprovedAt: new Date("2024-02-02"),
    evaluatorGoalsApprovedByUserId: "u1",
    companyAdminGoalsApprovedAt: null,
    companyAdminGoalsApprovedByUserId: null,
    evaluateeGoalsApprovedAt: new Date("2024-02-03"),
    evaluateeGoalsApprovedByUserId: "u2",
    goalsLockRevisionFingerprint: "fp-1",
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const a2 = mapAssignment({
    id: "asg-2",
    companyId: "c1",
    cycleId: "cy1",
    cycleParticipantId: "p1",
    relationship: "PEER",
    status: "ACTIVE",
    evaluateeEmployeeId: "ev1",
    evaluatorEmployeeId: "er2",
    goalsWorkflowStatus: "DRAFT",
    goalsSubmittedForAgreementAt: null,
    evaluatorGoalsApprovedAt: null,
    evaluateeGoalsApprovedAt: null,
    goalsLockRevisionFingerprint: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  assert.equal(a1.goalsWorkflowStatus, "LOCKED");
  assert.equal(a2.goalsWorkflowStatus, "DRAFT");
  assert.equal(a1.goalsLockRevisionFingerprint, "fp-1");
  assert.equal(a2.goalsLockRevisionFingerprint, null);
  assert.notEqual(a1.goalsWorkflowStatus, a2.goalsWorkflowStatus);
});

test("changing primary pick does not imply shared goals between assignments", () => {
  const unitDelegated = {
    id: "unit",
    relationship: "TOP_DOWN",
    orgSnapshot: { assignmentSource: "UNIT_DELEGATED" },
    createdAt: "2021-01-01",
  };
  const peer = {
    id: "peer",
    relationship: "PEER",
    orgSnapshot: {},
    createdAt: "2020-01-01",
  };
  const primary = pickPrimaryGoalAssignmentId([peer, unitDelegated]);
  assert.equal(primary, "unit");
  const primaryAgain = pickPrimaryGoalAssignmentId([unitDelegated, peer]);
  assert.equal(primaryAgain, "unit");
  assert.notEqual(peer.id, primary);
});