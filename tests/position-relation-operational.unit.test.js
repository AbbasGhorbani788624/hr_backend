import assert from "node:assert/strict";
import test from "node:test";
import {
  detectOperationalManagerialCycle,
  isPositionRelationOperational,
  isRelationDateWindowActiveOnDate,
  pickPrimaryManagerialParentPositionId,
} from "../src/modules/positions/position-relation-interval.js";

const rel = (overrides) => ({
  status: "ACTIVE",
  startDate: "2024-01-01",
  endDate: null,
  ...overrides,
});

test("isRelationDateWindowActiveOnDate ignores status", () => {
  assert.equal(
    isRelationDateWindowActiveOnDate(rel({ status: "INACTIVE" }), "2024-06-01"),
    true,
  );
});

test("isPositionRelationOperational requires ACTIVE and valid window", () => {
  assert.equal(isPositionRelationOperational(rel({}), "2024-06-01"), true);
  assert.equal(
    isPositionRelationOperational(rel({ status: "INACTIVE" }), "2024-06-01"),
    false,
    "INACTIVE never operational even if dates match",
  );
  assert.equal(
    isPositionRelationOperational(rel({ startDate: "2025-01-01" }), "2024-06-01"),
    false,
  );
  assert.equal(
    isPositionRelationOperational(rel({ endDate: "2024-05-31" }), "2024-06-01"),
    false,
  );
  assert.equal(
    isPositionRelationOperational(rel({ endDate: "2024-06-01" }), "2024-06-01"),
    true,
    "inclusive end date",
  );
});

test("pickPrimaryManagerialParentPositionId chooses latest operational start", () => {
  const parent = pickPrimaryManagerialParentPositionId(
    [
      {
        id: "a",
        parentPositionId: "old-parent",
        status: "ACTIVE",
        startDate: "2020-01-01",
        endDate: "2023-12-31",
      },
      {
        id: "b",
        parentPositionId: "new-parent",
        status: "ACTIVE",
        startDate: "2024-01-01",
        endDate: null,
      },
    ],
    "2024-06-01",
  );
  assert.equal(parent, "new-parent");
});

test("pickPrimaryManagerialParentPositionId ignores INACTIVE with open end", () => {
  const parent = pickPrimaryManagerialParentPositionId(
    [
      {
        id: "x",
        parentPositionId: "inactive-parent",
        status: "INACTIVE",
        startDate: "2024-01-01",
        endDate: null,
      },
      {
        id: "y",
        parentPositionId: "active-parent",
        status: "ACTIVE",
        startDate: "2023-01-01",
        endDate: null,
      },
    ],
    "2024-06-01",
  );
  assert.equal(parent, "active-parent");
});

test("detectOperationalManagerialCycle ignores INACTIVE edges on effective date", () => {
  const child = "child-pos";
  const mid = "mid-pos";
  const top = "top-pos";
  const snapRelations = [
    {
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "INACTIVE",
      startDate: "2020-01-01",
      endDate: null,
      childPositionEntityId: child,
      parentPositionEntityId: mid,
    },
    {
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "ACTIVE",
      startDate: "2020-01-01",
      endDate: null,
      childPositionEntityId: mid,
      parentPositionEntityId: top,
    },
  ];
  assert.equal(
    detectOperationalManagerialCycle(snapRelations, "2024-06-01"),
    false,
    "orphan child without operational parent is not a cycle",
  );
});

test("apply live-close gate: only operational relations at effectiveFrom", () => {
  const effectiveIso = "2024-06-15";
  const shouldCloseLiveRelation = (rel) =>
    isPositionRelationOperational(rel, effectiveIso);
  assert.equal(
    shouldCloseLiveRelation({
      status: "ACTIVE",
      startDate: "2020-01-01",
      endDate: null,
    }),
    true,
  );
  assert.equal(
    shouldCloseLiveRelation({
      status: "INACTIVE",
      startDate: "2020-01-01",
      endDate: null,
    }),
    false,
  );
  assert.equal(
    shouldCloseLiveRelation({
      status: "ACTIVE",
      startDate: "2025-01-01",
      endDate: null,
    }),
    false,
  );
});

test("detectOperationalManagerialCycle detects cycle among operational edges", () => {
  const relations = [
    {
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "ACTIVE",
      startDate: "2020-01-01",
      endDate: null,
      childPositionEntityId: "b",
      parentPositionEntityId: "a",
    },
    {
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "ACTIVE",
      startDate: "2020-01-01",
      endDate: null,
      childPositionEntityId: "a",
      parentPositionEntityId: "b",
    },
  ];
  assert.equal(detectOperationalManagerialCycle(relations, "2024-06-01"), true);
});