import assert from "node:assert/strict";
import { test } from "node:test";
import { isIntervalValidOnDate } from "../src/modules/shared/date-interval.js";
import { assignmentOverlapWindow } from "../src/modules/org-structure/position-job-assignment-pairs.util.js";

test("assignmentOverlapWindow: open-ended assignments overlap from latest start", () => {
  const window = assignmentOverlapWindow(
    "2024-01-01",
    null,
    "2024-06-01",
    null,
  );
  assert.deepEqual(window, {
    effectiveFrom: "2024-06-01",
    effectiveTo: null,
  });
});

test("assignmentOverlapWindow: no overlap returns null", () => {
  const window = assignmentOverlapWindow(
    "2024-01-01",
    "2024-05-31",
    "2024-06-01",
    null,
  );
  assert.equal(window, null);
});

test("derived link interval: active on open interval (exclusive end)", () => {
  const interval = { validFrom: "2024-01-01", validTo: null };
  assert.equal(isIntervalValidOnDate(interval, "2025-06-01"), true);
});

test("derived link interval: expired on validTo day (exclusive end)", () => {
  const interval = { validFrom: "2024-01-01", validTo: "2024-12-01" };
  assert.equal(isIntervalValidOnDate(interval, "2024-11-30"), true);
  assert.equal(isIntervalValidOnDate(interval, "2024-12-01"), false);
});