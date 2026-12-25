import assert from "node:assert/strict";
import { test } from "node:test";
import { mapCycleParticipant } from "../src/modules/evaluations/evaluation-cycle-participant.service.js";

test("mapCycleParticipant excludes goal agreement workflow fields", () => {
  const mapped = mapCycleParticipant({
    id: "p1",
    companyId: "c1",
    cycleId: "cy1",
    evaluateeEmployeeId: "e1",
    primaryGoalAssignmentId: "a1",
    createdAt: new Date("2024-01-01"),
    updatedAt: new Date("2024-01-02"),
    _count: { assignments: 3 },
  });
  assert.equal(mapped.id, "p1");
  assert.equal(mapped.primaryGoalAssignmentId, "a1");
  assert.equal(mapped.assignmentCount, 3);
  assert.equal("goalsWorkflowStatus" in mapped, false);
  assert.equal("goalsSubmittedForAgreementAt" in mapped, false);
  assert.equal("evaluatorGoalsApprovedAt" in mapped, false);
  assert.equal("companyAdminGoalsApprovedAt" in mapped, false);
});