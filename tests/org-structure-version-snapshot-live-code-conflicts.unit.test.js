import assert from "node:assert/strict";
import test from "node:test";
import { collectSnapshotLiveBusinessCodeConflicts } from "../src/modules/org-structure-version/org-structure-version-snapshot-live-code-conflicts.service.js";

test("detects department code conflict when live row has different entity id", async () => {
  const companyId = "c1111111-1111-4111-8111-111111111111";
  const content = {
    departments: [{ entityId: "d-new", code: "UNIT-00009", name: "Snap Unit" }],
    positions: [],
    jobs: [],
  };

  const prisma = {
    department: {
      findMany: async () => [
        { id: "d-live", code: "UNIT-00009", name: "Live Unit" },
      ],
    },
    position: { findMany: async () => [] },
    job: { findMany: async () => [] },
  };

  const items = await collectSnapshotLiveBusinessCodeConflicts(prisma, companyId, content);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "SNAPSHOT_DEPARTMENT_CODE_CONFLICTS_WITH_LIVE");
});

test("no conflict when snapshot entity id matches live id (update same row)", async () => {
  const companyId = "c1111111-1111-4111-8111-111111111111";
  const content = {
    departments: [{ entityId: "d-live", code: "UNIT-00009", name: "Unit" }],
    positions: [],
    jobs: [],
  };

  const prisma = {
    department: {
      findMany: async () => [
        { id: "d-live", code: "UNIT-00009", name: "Unit" },
      ],
    },
    position: { findMany: async () => [] },
    job: { findMany: async () => [] },
  };

  const items = await collectSnapshotLiveBusinessCodeConflicts(prisma, companyId, content);
  assert.equal(items.length, 0);
});