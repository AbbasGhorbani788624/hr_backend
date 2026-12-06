import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertValidIntervalBounds,
  intervalsOverlap,
  isIntervalValidOnDate,
} from "../src/modules/shared/date-interval.js";

test("validFrom inclusive, validTo exclusive", () => {
  const interval = {
    validFrom: "2024-06-01",
    validTo: "2024-12-01",
  };
  assert.equal(isIntervalValidOnDate(interval, "2024-05-31"), false);
  assert.equal(isIntervalValidOnDate(interval, "2024-06-01"), true);
  assert.equal(isIntervalValidOnDate(interval, "2024-11-30"), true);
  assert.equal(isIntervalValidOnDate(interval, "2024-12-01"), false);
});

test("open-ended validTo", () => {
  const interval = { validFrom: "2020-01-01", validTo: null };
  assert.equal(isIntervalValidOnDate(interval, "2030-01-01"), true);
});

test("intervalsOverlap detects partial overlap", () => {
  const a = { validFrom: "2024-01-01", validTo: "2024-07-01" };
  const b = { validFrom: "2024-06-01", validTo: "2025-01-01" };
  assert.equal(intervalsOverlap(a, b), true);
  const c = { validFrom: "2025-01-01", validTo: null };
  assert.equal(intervalsOverlap(a, c), false);
});

test("assertValidIntervalBounds rejects end before start", () => {
  assert.throws(
    () =>
      assertValidIntervalBounds({
        validFrom: "2024-06-01",
        validTo: "2024-05-31",
      }),
    (error) => error.code === "POSITION_JOB_REQUIREMENT_INVALID_RANGE",
  );
});

test("same-day validTo is allowed and means not valid on that day (exclusive end)", () => {
  assert.doesNotThrow(() =>
    assertValidIntervalBounds({
      validFrom: "2024-06-01",
      validTo: "2024-06-01",
    }),
  );
  assert.equal(
    isIntervalValidOnDate(
      { validFrom: "2024-06-01", validTo: "2024-06-01" },
      "2024-06-01",
    ),
    false,
  );
});