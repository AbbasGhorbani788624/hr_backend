import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeManagerPerformanceScore,
  MANAGER_RANKING_MIN_SAMPLE,
  rankManagerPerformanceRows,
} from "../src/modules/tenant-home/tenant-home-manager-ranking.util.js";

test("computeManagerPerformanceScore clamps to 0..1", () => {
  assert.equal(computeManagerPerformanceScore(10, 0, 10), 1);
  assert.equal(computeManagerPerformanceScore(0, 10, 10), 0);
  assert.equal(computeManagerPerformanceScore(5, 5, 10), 0.25);
});

test("rankManagerPerformanceRows enforces minimum sample and max three", () => {
  const rows = [
    {
      managerEmployeeId: "a",
      managerName: "A",
      departmentId: "d1",
      departmentName: "U1",
      total: 2,
      completed: 2,
      closed: 0,
    },
    {
      managerEmployeeId: "b",
      managerName: "B",
      departmentId: "d2",
      departmentName: "U2",
      total: 10,
      completed: 9,
      closed: 1,
    },
    {
      managerEmployeeId: "c",
      managerName: "C",
      departmentId: "d3",
      departmentName: "U3",
      total: 5,
      completed: 5,
      closed: 0,
    },
    {
      managerEmployeeId: "d",
      managerName: "D",
      departmentId: "d4",
      departmentName: "U4",
      total: 4,
      completed: 4,
      closed: 0,
    },
  ];
  const ranked = rankManagerPerformanceRows(rows);
  assert.equal(ranked.length, 3);
  assert.ok(ranked.every((row) => row.total >= MANAGER_RANKING_MIN_SAMPLE));
  assert.equal(ranked[0].managerEmployeeId, "c");
  assert.equal(ranked[1].managerEmployeeId, "d");
  assert.equal(ranked[2].managerEmployeeId, "b");
});

test("rankManagerPerformanceRows tie-breaks on fewer closed then more completed", () => {
  const ranked = rankManagerPerformanceRows([
    {
      managerEmployeeId: "x",
      managerName: "X",
      departmentId: "d1",
      departmentName: "U",
      total: 6,
      completed: 5,
      closed: 1,
    },
    {
      managerEmployeeId: "y",
      managerName: "Y",
      departmentId: "d2",
      departmentName: "U",
      total: 6,
      completed: 6,
      closed: 0,
    },
  ]);
  assert.equal(ranked[0].managerEmployeeId, "y");
});