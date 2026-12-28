import assert from "node:assert/strict";
import test from "node:test";
import {
  isOrgStructureSnapshotOwnedPositionRelation,
  mapLivePositionRelationToSnapshotRow,
} from "../src/modules/org-structure-version/org-structure-position-relation-snapshot.util.js";

test("isOrgStructureSnapshotOwnedPositionRelation: primary MANAGERIAL only", () => {
  assert.equal(
    isOrgStructureSnapshotOwnedPositionRelation({
      relationType: "MANAGERIAL",
      isPrimary: true,
    }),
    true,
  );
  assert.equal(
    isOrgStructureSnapshotOwnedPositionRelation({
      relationType: "MANAGERIAL",
      isPrimary: false,
    }),
    false,
  );
  assert.equal(
    isOrgStructureSnapshotOwnedPositionRelation({
      relationType: "REPORTING",
      isPrimary: true,
    }),
    false,
  );
  assert.equal(
    isOrgStructureSnapshotOwnedPositionRelation({
      relationType: "SUPERVISORY",
      isPrimary: true,
    }),
    false,
  );
});

test("mapLivePositionRelationToSnapshotRow preserves relationType", () => {
  const row = mapLivePositionRelationToSnapshotRow({
    id: "rel-1",
    parentPositionId: "p1",
    childPositionId: "p2",
    parentPosition: { title: "مدیر" },
    childPosition: { title: "کارشناس" },
    relationType: "MANAGERIAL",
    isPrimary: true,
    startDate: "2024-01-01",
    endDate: null,
    status: "ACTIVE",
  });
  assert.equal(row.entityId, "rel-1");
  assert.equal(row.relationType, "MANAGERIAL");
  assert.equal(row.isPrimary, true);
  assert.equal(row.parentPositionTitle, "مدیر");
});