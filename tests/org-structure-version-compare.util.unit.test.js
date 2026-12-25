import assert from "node:assert/strict";
import test from "node:test";
import {
  compareEntityCollections,
  compareLinkCollections,
  valuesEqual,
} from "../src/modules/org-structure-version/org-structure-version-compare.util.js";

test("valuesEqual: null, undefined, empty string", () => {
  assert.equal(valuesEqual(null, undefined), true);
  assert.equal(valuesEqual("", null), true);
  assert.equal(valuesEqual("", undefined), true);
});

test("valuesEqual: dates as Date, ISO string, date-only string", () => {
  assert.equal(valuesEqual(new Date("2024-06-15T12:00:00Z"), "2024-06-15"), true);
  assert.equal(valuesEqual("2024-06-15T00:00:00.000Z", "2024-06-15"), true);
  assert.equal(valuesEqual("2024-06-14", "2024-06-15"), false);
});

test("valuesEqual: numbers and numeric strings only when numeric option", () => {
  assert.equal(valuesEqual(3, "3", { numeric: true }), true);
  assert.equal(valuesEqual(3, "3"), false);
  assert.equal(valuesEqual("001", "1"), false);
  assert.equal(valuesEqual(3, 4), false);
});

test("compareEntityCollections: identical snapshots yield empty diff", () => {
  const rows = [
    { entityId: "a", name: "One", rank: 1 },
    { entityId: "b", name: "Two", rank: 2 },
  ];
  const diff = compareEntityCollections(rows, [...rows].reverse(), {
    labelFn: (row) => row.name,
    scalarFields: [
      ["name", "نام"],
      ["rank", "رتبه"],
    ],
  });
  assert.deepEqual(diff.summary, { added: 0, removed: 0, changed: 0 });
});

test("compareEntityCollections: field change not add/remove", () => {
  const left = [{ entityId: "x", name: "Alpha", code: "A" }];
  const right = [{ entityId: "x", name: "Beta", code: "A" }];
  const diff = compareEntityCollections(left, right, {
    labelFn: (row) => row.name,
    scalarFields: [
      ["name", "نام"],
      ["code", "کد"],
    ],
  });
  assert.equal(diff.summary.added, 0);
  assert.equal(diff.summary.removed, 0);
  assert.equal(diff.summary.changed, 1);
  assert.equal(diff.changed[0].fieldChanges.length, 1);
  assert.equal(diff.changed[0].fieldChanges[0].field, "name");
});

test("compareEntityCollections: added and removed", () => {
  const left = [{ entityId: "1", name: "Old" }];
  const right = [{ entityId: "2", name: "New" }];
  const diff = compareEntityCollections(left, right, {
    labelFn: (row) => row.name,
    scalarFields: [["name", "نام"]],
  });
  assert.equal(diff.summary.added, 1);
  assert.equal(diff.summary.removed, 1);
  assert.equal(diff.added[0].entityId, "2");
  assert.equal(diff.removed[0].entityId, "1");
});

test("compareLinkCollections: same position+job with validFrom change is changed not swapped", () => {
  const left = [
    {
      positionEntityId: "p1",
      jobEntityId: "j1",
      validFrom: "2024-01-01",
      validTo: null,
    },
  ];
  const right = [
    {
      positionEntityId: "p1",
      jobEntityId: "j1",
      validFrom: "2024-06-01",
      validTo: null,
    },
  ];
  const keyFn = (row) => `${row.positionEntityId}\0${row.jobEntityId}`;
  const diff = compareLinkCollections(left, right, {
    linkKeyFn: keyFn,
    labelFn: () => "link",
    scalarFields: [
      ["validFrom", "از"],
      ["validTo", "تا"],
    ],
  });
  assert.equal(diff.summary.added, 0);
  assert.equal(diff.summary.removed, 0);
  assert.equal(diff.summary.changed, 1);
});

test("compareLinkCollections: distinct interval keys keep both rows", () => {
  const left = [
    {
      positionEntityId: "p",
      jobEntityId: "j",
      validFrom: "2024-01-01",
      validTo: "2024-05-31",
    },
    {
      positionEntityId: "p",
      jobEntityId: "j",
      validFrom: "2024-06-01",
      validTo: null,
    },
  ];
  const right = [...left];
  const keyFn = (row) =>
    `${row.positionEntityId}\0${row.jobEntityId}\0${row.validFrom}\0${row.validTo ?? ""}`;
  const diff = compareLinkCollections(left, right, {
    linkKeyFn: keyFn,
    labelFn: () => "L",
    scalarFields: [["validFrom", "از"]],
  });
  assert.deepEqual(diff.summary, { added: 0, removed: 0, changed: 0 });
});

test("compareLinkCollections: duplicate keys — last row wins (documented limitation)", () => {
  const left = [
    {
      positionEntityId: "p",
      jobEntityId: "j",
      validFrom: "2024-01-01",
      validTo: null,
    },
    {
      positionEntityId: "p",
      jobEntityId: "j",
      validFrom: "2024-06-01",
      validTo: "2024-12-31",
    },
  ];
  const right = [{ positionEntityId: "p", jobEntityId: "j", validFrom: "2024-06-01", validTo: null }];
  const diff = compareLinkCollections(left, right, {
    linkKeyFn: (row) => `${row.positionEntityId}\0${row.jobEntityId}`,
    labelFn: () => "L",
    scalarFields: [
      ["validFrom", "از"],
      ["validTo", "تا"],
    ],
  });
  assert.equal(diff.summary.removed, 0);
  assert.equal(diff.summary.added, 0);
  // Map keeps last left row (validFrom 2024-06-01); first interval 2024-01-01 is dropped.
  assert.equal(diff.summary.changed, 1);
  assert.equal(diff.changed[0].fieldChanges.some((c) => c.field === "validTo"), true);
});