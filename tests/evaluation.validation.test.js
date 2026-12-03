import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isStoredProfileSnapshot,
  validateSnapshotAsOfDate,
  assertForceSnapshotAllowed,
  assertPositionJobRequirementForSnapshot,
} from "../src/modules/evaluations/evaluation.validation.js";

test("isStoredProfileSnapshot accepts legacy capturedAt blobs", () => {
  assert.equal(isStoredProfileSnapshot({ capturedAt: "2020-01-01" }), true);
  assert.equal(isStoredProfileSnapshot({ profileResolution: {} }), true);
  assert.equal(isStoredProfileSnapshot({}), false);
});

test("validateSnapshotAsOfDate enforces cycle window and future ban", () => {
  const cycle = {
    startDate: new Date("2024-01-01"),
    endDate: new Date("2024-12-31"),
  };
  assert.equal(validateSnapshotAsOfDate(cycle, "2024-06-01"), "2024-06-01");

  assert.throws(
    () => validateSnapshotAsOfDate(cycle, "2025-01-01"),
    (error) => error.code === "AS_OF_DATE_OUT_OF_CYCLE",
  );

  const farFuture = "2099-01-01";
  assert.throws(
    () => validateSnapshotAsOfDate(cycle, farFuture),
    (error) =>
      error.code === "AS_OF_DATE_OUT_OF_CYCLE" ||
      error.code === "AS_OF_DATE_FUTURE",
  );
});

test("assertForceSnapshotAllowed blocks completed assignment", () => {
  assert.throws(
    () =>
      assertForceSnapshotAllowed(
        { status: "SUBMITTED" },
        { status: "ACTIVE" },
      ),
    (error) => error.code === "SNAPSHOT_FORCE_LIFECYCLE_BLOCKED",
  );
});

test("assertPositionJobRequirementForSnapshot policy", () => {
  assert.throws(
    () => assertPositionJobRequirementForSnapshot("INVALID", {}),
    (error) => error.code === "PROFILE_SNAPSHOT_FORBIDDEN",
  );
  assert.throws(
    () => assertPositionJobRequirementForSnapshot("NOT_APPLICABLE", {}),
    (error) => error.code === "PROFILE_SNAPSHOT_NOT_APPLICABLE",
  );
  assert.doesNotThrow(() =>
    assertPositionJobRequirementForSnapshot("NOT_APPLICABLE", {
      allowNotApplicableSnapshot: true,
    }),
  );
  assert.throws(
    () => assertPositionJobRequirementForSnapshot("UNKNOWN", {}),
    (error) => error.code === "PROFILE_SNAPSHOT_POLICY_UNRESOLVED",
  );
});