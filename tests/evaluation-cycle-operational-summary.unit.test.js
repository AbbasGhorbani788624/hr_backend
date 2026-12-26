import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCycleOperationalSummary,
  rollupAssignmentsForOperational,
} from "../src/modules/evaluations/evaluation-cycle-operational-summary.service.js";

test("rollup counts active FINAL for awaiting publish", () => {
  const rollup = rollupAssignmentsForOperational([
    { status: "ACTIVE", currentPhase: "FINAL" },
    { status: "COMPLETED", currentPhase: "FINAL" },
  ]);
  assert.equal(rollup.active, 1);
  assert.deepEqual(rollup.activeFinalAssignmentIds.length, 1);
});

test("buildCycleOperationalSummary marks deadlines passed", () => {
  const cycle = {
    initialEndsAt: new Date("2020-01-01"),
    duringEndsAt: new Date("2020-06-01"),
    finalEndsAt: new Date("2020-12-01"),
  };
  const rollup = rollupAssignmentsForOperational([
    { status: "ACTIVE", currentPhase: "FINAL" },
  ]);
  const summary = buildCycleOperationalSummary({
    cycle,
    rollup,
    awaitingPublishCount: 1,
    now: new Date("2025-01-01"),
  });
  assert.equal(summary.awaitingPublishCount, 1);
  assert.equal(summary.allPhaseDeadlinesPassed, true);
  assert.equal(summary.openAssignmentCount, 1);
});