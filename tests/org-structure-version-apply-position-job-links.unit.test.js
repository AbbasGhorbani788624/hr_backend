import assert from "node:assert/strict";
import test from "node:test";
import { applySnapshotPositionJobLinksToLive } from "../src/modules/org-structure-version/org-structure-version-apply-position-job-links.service.js";

const createMockTx = (initialRows = []) => {
  const store = initialRows.map((row) => ({ ...row }));
  return {
    positionJobRequirement: {
      findMany: async () => store.map((row) => ({ ...row })),
      create: async ({ data }) => {
        store.push({ ...data });
        return data;
      },
      update: async ({ where, data }) => {
        const index = store.findIndex((row) => row.id === where.id);
        assert.notEqual(index, -1);
        store[index] = { ...store[index], ...data };
        return store[index];
      },
    },
    _store: store,
  };
};

const snapshotContent = (links) => ({
  positionJobLinks: links,
});

test("applySnapshotPositionJobLinksToLive: creates structural link from snapshot", async () => {
  const tx = createMockTx();
  const result = await applySnapshotPositionJobLinksToLive(
    tx,
    "company-1",
    snapshotContent([
      {
        positionEntityId: "p1",
        jobEntityId: "j1",
        validFrom: "2024-01-01",
        validTo: null,
      },
    ]),
    "2024-06-01",
  );
  assert.equal(result.upserted, 1);
  assert.equal(tx._store.length, 1);
  assert.equal(tx._store[0].positionId, "p1");
  assert.equal(tx._store[0].jobId, "j1");
});

test("applySnapshotPositionJobLinksToLive: updates validTo when interval exists", async () => {
  const tx = createMockTx([
    {
      id: "live-1",
      companyId: "company-1",
      positionId: "p1",
      jobId: "j1",
      validFrom: new Date("2020-01-01"),
      validTo: null,
      isPrimary: false,
    },
  ]);
  await applySnapshotPositionJobLinksToLive(
    tx,
    "company-1",
    snapshotContent([
      {
        positionEntityId: "p1",
        jobEntityId: "j1",
        validFrom: "2020-01-01",
        validTo: "2024-05-31",
      },
    ]),
    "2024-06-01",
  );
  assert.ok(tx._store[0].validTo instanceof Date);
});

test("applySnapshotPositionJobLinksToLive: closes active live interval removed from snapshot", async () => {
  const tx = createMockTx([
    {
      id: "live-old",
      companyId: "company-1",
      positionId: "p1",
      jobId: "j1",
      validFrom: new Date("2019-01-01"),
      validTo: null,
      isPrimary: false,
    },
  ]);
  const result = await applySnapshotPositionJobLinksToLive(
    tx,
    "company-1",
    snapshotContent([
      {
        positionEntityId: "p1",
        jobEntityId: "j1",
        validFrom: "2024-06-01",
        validTo: null,
      },
    ]),
    "2024-06-01",
  );
  assert.equal(result.closed, 1);
  const closedRow = tx._store.find((row) => row.id === "live-old");
  assert.ok(closedRow?.validTo instanceof Date);
});

test("applySnapshotPositionJobLinksToLive: does not touch pairs outside snapshot", async () => {
  const tx = createMockTx([
    {
      id: "unmanaged",
      companyId: "company-1",
      positionId: "p-other",
      jobId: "j-other",
      validFrom: new Date("2020-01-01"),
      validTo: null,
      isPrimary: false,
    },
  ]);
  await applySnapshotPositionJobLinksToLive(
    tx,
    "company-1",
    snapshotContent([
      {
        positionEntityId: "p1",
        jobEntityId: "j1",
        validFrom: "2024-01-01",
        validTo: null,
      },
    ]),
    "2024-06-01",
  );
  const untouched = tx._store.find((row) => row.id === "unmanaged");
  assert.equal(untouched?.validTo, null);
});

test("applySnapshotPositionJobLinksToLive: repeated apply is idempotent on create path", async () => {
  const tx = createMockTx();
  const content = snapshotContent([
    {
      positionEntityId: "p1",
      jobEntityId: "j1",
      validFrom: "2024-01-01",
      validTo: null,
    },
  ]);
  await applySnapshotPositionJobLinksToLive(tx, "company-1", content, "2024-06-01");
  const countAfterFirst = tx._store.length;
  const second = await applySnapshotPositionJobLinksToLive(
    tx,
    "company-1",
    content,
    "2024-06-01",
  );
  assert.equal(countAfterFirst, 1);
  assert.equal(tx._store.length, 1);
  assert.equal(second.upserted, 0);
});

test("applySnapshotPositionJobLinksToLive: preserves expired historical row", async () => {
  const tx = createMockTx([
    {
      id: "historical",
      companyId: "company-1",
      positionId: "p1",
      jobId: "j1",
      validFrom: new Date("2018-01-01"),
      validTo: new Date("2019-12-31"),
      isPrimary: false,
    },
  ]);
  const result = await applySnapshotPositionJobLinksToLive(
    tx,
    "company-1",
    snapshotContent([
      {
        positionEntityId: "p1",
        jobEntityId: "j1",
        validFrom: "2024-01-01",
        validTo: null,
      },
    ]),
    "2024-06-01",
  );
  assert.equal(result.closed, 0);
  const historical = tx._store.find((row) => row.id === "historical");
  assert.equal(historical?.validTo.toISOString().slice(0, 10), "2019-12-31");
});