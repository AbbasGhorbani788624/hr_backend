import assert from "node:assert/strict";
import test from "node:test";
import { parseDate } from "../src/utils/dates.js";
import {
  ORG_STRUCTURE_VERSION_VALID_FROM_FUTURE,
  assertDecreeValidFromNotFuture,
  compareDateOnlyIso,
  isDecreeValidFromInFuture,
} from "../src/modules/org-structure-version/org-structure-version-decree-valid-from.js";

test("compareDateOnlyIso orders ISO date strings", () => {
  assert.equal(compareDateOnlyIso("2026-01-01", "2026-01-02"), -1);
  assert.equal(compareDateOnlyIso("2026-12-31", "2026-01-01"), 1);
  assert.equal(compareDateOnlyIso("2026-06-15", "2026-06-15"), 0);
});

test("assertDecreeValidFromNotFuture: past and today accepted", () => {
  assert.doesNotThrow(() =>
    assertDecreeValidFromNotFuture("2020-01-01", {
      referenceTodayIso: "2026-12-27",
    }),
  );
  assert.doesNotThrow(() =>
    assertDecreeValidFromNotFuture("2026-12-27", {
      referenceTodayIso: "2026-12-27",
    }),
  );
});

test("assertDecreeValidFromNotFuture: future rejected with domain code", () => {
  assert.throws(
    () =>
      assertDecreeValidFromNotFuture("2027-01-01", {
        referenceTodayIso: "2026-12-27",
      }),
    (error) => error.code === ORG_STRUCTURE_VERSION_VALID_FROM_FUTURE,
  );
});

test("isDecreeValidFromInFuture respects reference today (timezone policy hook)", () => {
  const ref = "2026-12-27";
  assert.equal(
    isDecreeValidFromInFuture(parseDate("2027-01-15"), { referenceTodayIso: ref }),
    true,
  );
  assert.equal(
    isDecreeValidFromInFuture(parseDate("2025-06-01"), { referenceTodayIso: ref }),
    false,
  );
});