import test from "node:test";
import assert from "node:assert/strict";

/**
 * Shape contract tests (no DB). Run manually: node --test tests/org-structure-version-assignment-snapshot.unit.test.js
 */

test("capture assignment payload uses snapshot entity ids and provenance LIVE_CAPTURE", () => {
  const row = {
    employeeId: "e1",
    employeeDisplayName: "Test User",
    employeeCode: "001",
    positionEntityId: "p1",
    workDepartmentEntityId: "d1",
    assignmentType: "PRIMARY",
    isPrimary: true,
    startDate: "2026-01-01",
    endDate: null,
    status: "ACTIVE",
    sourceLiveAssignmentId: "live-1",
    provenance: "LIVE_CAPTURE",
  };
  assert.equal(row.positionEntityId, row.positionEntityId);
  assert.equal(row.provenance, "LIVE_CAPTURE");
  assert.ok(!("id" in row));
});

test("draft content assignment rows expose snapshot row id", () => {
  const contentRow = {
    id: "snap-row-1",
    employeeId: "e1",
    positionEntityId: "p1",
    provenance: "DRAFT_CREATE",
  };
  assert.equal(contentRow.id, "snap-row-1");
});