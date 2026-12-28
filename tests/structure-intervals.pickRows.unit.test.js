import assert from "node:assert/strict";
import test from "node:test";
import {
  listDepartmentIntervalsOnDate,
  listJobIntervalsOnDate,
  listPositionIntervalsOnDate,
} from "../src/modules/org-structure-temporal/structure-intervals.service.js";

const mockPrisma = (delegate, rows) => ({
  [delegate]: {
    findMany: async () => rows,
  },
});

const ACTIVE = "ACTIVE";

test("multiple positions in one department — all returned", async () => {
  const rows = [
    {
      positionId: "p1",
      departmentId: "d1",
      validFrom: new Date("2026-01-01"),
      validTo: null,
      status: ACTIVE,
      title: "A",
    },
    {
      positionId: "p2",
      departmentId: "d1",
      validFrom: new Date("2026-01-01"),
      validTo: null,
      status: ACTIVE,
      title: "B",
    },
  ];
  const picked = await listPositionIntervalsOnDate(
    mockPrisma("positionStructureInterval", rows),
    { companyId: "c", asOfDate: "2026-06-01", statusFilter: ACTIVE },
  );
  assert.equal(picked.length, 2);
  assert.deepEqual(
    new Set(picked.map((r) => r.positionId)),
    new Set(["p1", "p2"]),
  );
});

test("multiple departments — each picked independently", async () => {
  const rows = [
    {
      departmentId: "d1",
      validFrom: new Date("2026-01-01"),
      validTo: null,
      status: ACTIVE,
      name: "D1",
    },
    {
      departmentId: "d2",
      validFrom: new Date("2026-01-01"),
      validTo: null,
      status: ACTIVE,
      name: "D2",
    },
    {
      positionId: "p1",
      departmentId: "d1",
      validFrom: new Date("2026-01-01"),
      validTo: null,
      status: ACTIVE,
    },
    {
      positionId: "p2",
      departmentId: "d2",
      validFrom: new Date("2026-01-01"),
      validTo: null,
      status: ACTIVE,
    },
  ];
  const depts = await listDepartmentIntervalsOnDate(
    mockPrisma("departmentStructureInterval", rows.filter((r) => r.departmentId && !r.positionId)),
    { companyId: "c", asOfDate: "2026-06-01" },
  );
  const positions = await listPositionIntervalsOnDate(
    mockPrisma("positionStructureInterval", rows.filter((r) => r.positionId)),
    { companyId: "c", asOfDate: "2026-06-01" },
  );
  assert.equal(depts.length, 2);
  assert.equal(positions.length, 2);
});

test("position temporal versions — newest valid validFrom wins", async () => {
  const rows = [
    {
      positionId: "p1",
      departmentId: "d1",
      validFrom: new Date("2026-01-01"),
      validTo: new Date("2026-07-01"),
      status: ACTIVE,
      title: "old",
    },
    {
      positionId: "p1",
      departmentId: "d1",
      validFrom: new Date("2026-07-01"),
      validTo: null,
      status: ACTIVE,
      title: "new",
    },
  ];
  const picked = await listPositionIntervalsOnDate(
    mockPrisma("positionStructureInterval", rows),
    { companyId: "c", asOfDate: "2026-08-01" },
  );
  assert.equal(picked.length, 1);
  assert.equal(picked[0].title, "new");
});

test("department temporal versions — newest valid validFrom wins", async () => {
  const rows = [
    {
      departmentId: "d1",
      validFrom: new Date("2026-01-01"),
      validTo: new Date("2026-07-01"),
      status: ACTIVE,
      name: "old",
    },
    {
      departmentId: "d1",
      validFrom: new Date("2026-07-01"),
      validTo: null,
      status: ACTIVE,
      name: "new",
    },
  ];
  const picked = await listDepartmentIntervalsOnDate(
    mockPrisma("departmentStructureInterval", rows),
    { companyId: "c", asOfDate: "2026-08-01" },
  );
  assert.equal(picked.length, 1);
  assert.equal(picked[0].name, "new");
});

test("job intervals use jobId entity key (unaffected by departmentId-like fields)", async () => {
  const rows = [
    {
      jobId: "j1",
      jobFamilyId: "jf1",
      validFrom: new Date("2026-01-01"),
      validTo: null,
      status: ACTIVE,
      title: "J1",
    },
    {
      jobId: "j2",
      jobFamilyId: "jf1",
      validFrom: new Date("2026-01-01"),
      validTo: null,
      status: ACTIVE,
      title: "J2",
    },
  ];
  const picked = await listJobIntervalsOnDate(mockPrisma("jobStructureInterval", rows), {
    companyId: "c",
    asOfDate: "2026-06-01",
  });
  assert.equal(picked.length, 2);
});

test("rows missing primary entity id are skipped", async () => {
  const rows = [
    {
      positionId: null,
      departmentId: "d1",
      validFrom: new Date("2026-01-01"),
      validTo: null,
      status: ACTIVE,
    },
    {
      positionId: "p1",
      departmentId: "d1",
      validFrom: new Date("2026-01-01"),
      validTo: null,
      status: ACTIVE,
    },
  ];
  const picked = await listPositionIntervalsOnDate(
    mockPrisma("positionStructureInterval", rows),
    { companyId: "c", asOfDate: "2026-06-01" },
  );
  assert.equal(picked.length, 1);
  assert.equal(picked[0].positionId, "p1");
});