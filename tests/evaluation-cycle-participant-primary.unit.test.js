import assert from "node:assert/strict";
import { test } from "node:test";
import { pickPrimaryGoalAssignmentId } from "../src/modules/evaluations/evaluation-cycle-participant-primary.js";

test("pickPrimaryGoalAssignmentId prefers UNIT_DELEGATED TOP_DOWN over line TOP_DOWN", () => {
  const lineManager = {
    id: "a-line",
    relationship: "TOP_DOWN",
    orgSnapshot: { assignmentSource: "DEPARTMENT_MANAGER" },
    createdAt: "2020-01-01",
  };
  const unitDelegated = {
    id: "a-unit",
    relationship: "TOP_DOWN",
    orgSnapshot: { assignmentSource: "UNIT_DELEGATED" },
    createdAt: "2021-01-01",
  };
  assert.equal(
    pickPrimaryGoalAssignmentId([lineManager, unitDelegated]),
    "a-unit",
  );
});

test("pickPrimaryGoalAssignmentId prefers TOP_DOWN over PEER", () => {
  const peer = {
    id: "a-peer",
    relationship: "PEER",
    orgSnapshot: {},
    createdAt: "2019-01-01",
  };
  const topDown = {
    id: "a-top",
    relationship: "TOP_DOWN",
    orgSnapshot: { assignmentSource: "POSITION_MANAGER" },
    createdAt: "2022-01-01",
  };
  assert.equal(pickPrimaryGoalAssignmentId([peer, topDown]), "a-top");
});

test("pickPrimaryGoalAssignmentId returns earliest when ranks tie", () => {
  const newer = {
    id: "newer",
    relationship: "PEER",
    orgSnapshot: {},
    createdAt: "2022-01-01",
  };
  const older = {
    id: "older",
    relationship: "PEER",
    orgSnapshot: {},
    createdAt: "2020-01-01",
  };
  assert.equal(pickPrimaryGoalAssignmentId([newer, older]), "older");
});