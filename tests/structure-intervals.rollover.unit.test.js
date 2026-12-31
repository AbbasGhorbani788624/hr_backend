import assert from "node:assert/strict";
import test from "node:test";
import { parseDate } from "../src/utils/dates.js";
import {
  closeOpenIntervalAtStructuralEffective,
  rolloverInterval,
} from "../src/modules/org-structure-temporal/structure-intervals.service.js";

const makeTx = (state) => {
  const tables = state.tables ?? {};
  const getRows = (delegate) => tables[delegate] ?? [];

  return {
    [state.delegate]: {
      findFirst: async ({ where, orderBy }) => {
        const rows = getRows(state.delegate).filter(
          (r) =>
            r.companyId === where.companyId &&
            r[state.entityIdField] === where[state.entityIdField] &&
            (where.validTo === undefined || where.validTo === null
              ? r.validTo == null
              : true),
        );
        if (orderBy?.validFrom === "desc") {
          rows.sort((a, b) => b.validFrom.getTime() - a.validFrom.getTime());
        }
        return rows[0] ?? null;
      },
      update: async ({ where, data }) => {
        const rows = getRows(state.delegate);
        const idx = rows.findIndex((r) => r.id === where.id);
        assert.notEqual(idx, -1);
        rows[idx] = { ...rows[idx], ...data };
        state.updates = (state.updates ?? 0) + 1;
        return rows[idx];
      },
      create: async ({ data }) => {
        const row = { id: `row-${getRows(state.delegate).length + 1}`, ...data };
        tables[state.delegate] = [...getRows(state.delegate), row];
        state.creates = (state.creates ?? 0) + 1;
        return row;
      },
    },
    _state: state,
    _tables: tables,
  };
};

test("rolloverInterval: same-day change updates row and recordedAt without create", async () => {
  const today = parseDate("2026-12-30");
  const open = {
    id: "int-1",
    companyId: "c1",
    jobId: "j1",
    title: "Old",
    code: null,
    jobFamilyId: null,
    jobLevelId: null,
    parentJobId: null,
    status: "ACTIVE",
    validFrom: today,
    validTo: null,
    recordedAt: new Date("2026-12-30T09:00:00Z"),
  };
  const state = {
    delegate: "jobStructureInterval",
    entityIdField: "jobId",
    tables: { jobStructureInterval: [open] },
    updates: 0,
    creates: 0,
  };
  const tx = makeTx(state);

  const result = await rolloverInterval(tx, {
    delegate: "jobStructureInterval",
    entityIdField: "jobId",
    entityId: "j1",
    companyId: "c1",
    effectiveFrom: "2026-12-30",
    snapshot: {
      title: "New",
      code: null,
      jobFamilyId: null,
      jobLevelId: null,
      parentJobId: null,
      status: "ACTIVE",
    },
    compareKeys: ["title", "code", "jobFamilyId", "jobLevelId", "parentJobId", "status"],
  });

  assert.equal(result.title, "New");
  assert.equal(state.updates, 1);
  assert.equal(state.creates, 0);
  assert.equal(state.tables.jobStructureInterval.length, 1);
  assert.ok(result.recordedAt > open.recordedAt);
});

test("rolloverInterval: prior day open still closes and creates", async () => {
  const state = {
    delegate: "jobStructureInterval",
    entityIdField: "jobId",
    tables: {
      jobStructureInterval: [
        {
          id: "int-1",
          companyId: "c1",
          jobId: "j1",
          title: "Old",
          code: null,
          jobFamilyId: null,
          jobLevelId: null,
          parentJobId: null,
          status: "ACTIVE",
          validFrom: parseDate("2026-12-29"),
          validTo: null,
          recordedAt: new Date("2026-12-29T09:00:00Z"),
        },
      ],
    },
    updates: 0,
    creates: 0,
  };
  const tx = makeTx(state);

  await rolloverInterval(tx, {
    delegate: "jobStructureInterval",
    entityIdField: "jobId",
    entityId: "j1",
    companyId: "c1",
    effectiveFrom: "2026-12-30",
    snapshot: {
      title: "New",
      code: null,
      jobFamilyId: null,
      jobLevelId: null,
      parentJobId: null,
      status: "ACTIVE",
    },
    compareKeys: ["title", "code", "jobFamilyId", "jobLevelId", "parentJobId", "status"],
  });

  assert.equal(state.creates, 1);
  assert.equal(state.tables.jobStructureInterval.length, 2);
  assert.equal(state.tables.jobStructureInterval[0].validTo?.toISOString().slice(0, 10), "2026-12-30");
});

test("closeOpenIntervalAtStructuralEffective: same-day collapses with validTo equal validFrom", async () => {
  const today = parseDate("2026-12-30");
  const state = {
    delegate: "positionConditionInterval",
    entityIdField: "conditionId",
    tables: {
      positionConditionInterval: [
        {
          id: "c-int",
          companyId: "c1",
          conditionId: "fc1",
          positionId: "p1",
          validFrom: today,
          validTo: null,
          recordedAt: new Date("2026-12-30T08:00:00Z"),
        },
      ],
    },
  };
  const tx = makeTx(state);

  const closed = await closeOpenIntervalAtStructuralEffective(
    tx,
    "positionConditionInterval",
    { companyId: "c1", entityIdField: "conditionId", entityId: "fc1" },
    "2026-12-30",
  );

  assert.equal(closed.validTo?.toISOString().slice(0, 10), "2026-12-30");
  assert.equal(state.tables.positionConditionInterval.length, 1);
});