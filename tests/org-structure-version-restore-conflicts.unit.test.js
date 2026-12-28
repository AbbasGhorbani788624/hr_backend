import assert from "node:assert/strict";
import test from "node:test";
import {
  RESTORE_CONFLICT_LEVEL,
  assertRestoreFromBaseAllowed,
  mapPreflightItemToRestoreConflict,
} from "../src/modules/org-structure-version/org-structure-version-restore-conflicts.service.js";

test("maps preflight critical to BLOCKING with remediation", () => {
  const row = mapPreflightItemToRestoreConflict(
    {
      kind: "POSITION_ASSIGNMENT_NOT_IN_SNAPSHOT",
      severity: "critical",
      message: "کارمند انتساب دارد",
      employeeName: "علی",
    },
    RESTORE_CONFLICT_LEVEL.BLOCKING,
  );
  assert.equal(row.level, "BLOCKING");
  assert.equal(row.category, "ASSIGNMENT");
  assert.ok(row.remediation?.includes("پرسنلی"));
});

test("assertRestoreFromBaseAllowed throws ORG_STRUCTURE_RESTORE_BLOCKED", () => {
  try {
    assertRestoreFromBaseAllowed({
      canCreateProposedVersion: false,
      blocking: [{ kind: "X", level: "BLOCKING", message: "m" }],
      assignmentConflicts: [],
      structuralBlocking: [],
    });
    assert.fail("expected throw");
  } catch (error) {
    assert.equal(error.code, "ORG_STRUCTURE_RESTORE_BLOCKED");
    assert.equal(error.statusCode, 409);
  }
});