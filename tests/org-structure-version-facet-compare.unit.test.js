import assert from "node:assert/strict";
import test from "node:test";
import {
  compareAllPositionFacets,
  comparePositionFacetLists,
  FACET_KIND_CONFIG,
} from "../src/modules/org-structure-version/org-structure-facet-snapshot.util.js";

test("comparePositionFacetLists: stable id — title change is field change", () => {
  const config = FACET_KIND_CONFIG.responsibility;
  const left = [
    {
      responsibilityId: "rid-1",
      title: "گزارش‌دهی",
      importance: "MEDIUM",
    },
  ];
  const right = [
    {
      responsibilityId: "rid-1",
      title: "گزارش‌دهی هفتگی",
      importance: "MEDIUM",
    },
  ];
  const diff = comparePositionFacetLists(left, right, config);
  assert.equal(diff.added.length, 0);
  assert.equal(diff.removed.length, 0);
  assert.equal(diff.fieldChanges.length, 1);
  assert.equal(diff.fieldChanges[0].field, "title");
});

test("comparePositionFacetLists: legacy without id — composite key", () => {
  const config = FACET_KIND_CONFIG.authority;
  const row = { title: "تأیید مالی", authorityType: "BUDGET" };
  const diff = comparePositionFacetLists([row], [{ ...row }], config);
  assert.equal(diff.added.length, 0);
  assert.equal(diff.removed.length, 0);
  assert.equal(diff.fieldChanges.length, 0);
});

test("compareAllPositionFacets: aggregates per position", () => {
  const left = [
    {
      entityId: "pos-1",
      title: "مدیر",
      responsibilities: [
        { responsibilityId: "r1", title: "A", importance: "HIGH" },
      ],
      authorities: [],
      conditions: [],
    },
  ];
  const right = [
    {
      entityId: "pos-1",
      title: "مدیر",
      responsibilities: [
        { responsibilityId: "r1", title: "A", importance: "LOW" },
      ],
      authorities: [],
      conditions: [],
    },
  ];
  const result = compareAllPositionFacets(left, right);
  assert.equal(result.byPosition.length, 1);
  assert.equal(result.byPosition[0].responsibility.fieldChanges.length, 1);
  assert.equal(result.totals.responsibilities.fieldChanges, 1);
});