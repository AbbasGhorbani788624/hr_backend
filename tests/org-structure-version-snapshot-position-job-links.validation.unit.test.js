import assert from "node:assert/strict";
import test from "node:test";
import {
  collectSnapshotPositionJobLinkCriticalIssues,
} from "../src/modules/org-structure-version/org-structure-version-snapshot-position-job-links.validation.js";

const baseMaps = () => {
  const positionByEntityId = new Map([
    ["p1", { entityId: "p1", title: "Position One" }],
  ]);
  const jobByEntityId = new Map([["j1", { entityId: "j1", title: "Job One" }]]);
  return { positionByEntityId, jobByEntityId, asOfDate: "2024-06-01" };
};

const contentWithLinks = (links) => ({
  positions: [{ entityId: "p1", title: "Position One", status: "ACTIVE" }],
  jobs: [{ entityId: "j1", title: "Job One", status: "ACTIVE" }],
  positionJobLinks: links,
});

test("collectSnapshotPositionJobLinkCriticalIssues: missing position is critical", () => {
  const issues = collectSnapshotPositionJobLinkCriticalIssues(
    contentWithLinks([
      {
        positionEntityId: "missing-pos",
        jobEntityId: "j1",
        validFrom: "2020-01-01",
        validTo: null,
      },
    ]),
    baseMaps(),
  );
  assert.ok(
    issues.some((row) => row.kind === "SNAPSHOT_BROKEN_POSITION_JOB_LINK_POSITION"),
  );
});

test("collectSnapshotPositionJobLinkCriticalIssues: overlapping intervals on same pair", () => {
  const issues = collectSnapshotPositionJobLinkCriticalIssues(
    contentWithLinks([
      {
        positionEntityId: "p1",
        jobEntityId: "j1",
        validFrom: "2020-01-01",
        validTo: "2025-12-31",
      },
      {
        positionEntityId: "p1",
        jobEntityId: "j1",
        validFrom: "2024-01-01",
        validTo: null,
      },
    ]),
    baseMaps(),
  );
  assert.ok(
    issues.some((row) => row.kind === "SNAPSHOT_POSITION_JOB_LINK_OVERLAP"),
  );
});

test("collectSnapshotPositionJobLinkCriticalIssues: multiple active on asOf date", () => {
  const issues = collectSnapshotPositionJobLinkCriticalIssues(
    contentWithLinks([
      {
        positionEntityId: "p1",
        jobEntityId: "j1",
        validFrom: "2020-01-01",
        validTo: null,
      },
      {
        positionEntityId: "p1",
        jobEntityId: "j1",
        validFrom: "2024-01-01",
        validTo: null,
      },
    ]),
    { ...baseMaps(), asOfDate: "2024-06-01" },
  );
  assert.ok(
    issues.some((row) => row.kind === "SNAPSHOT_POSITION_JOB_LINK_MULTIPLE_ACTIVE"),
  );
});

test("collectSnapshotPositionJobLinkCriticalIssues: valid single link has no issues", () => {
  const issues = collectSnapshotPositionJobLinkCriticalIssues(
    contentWithLinks([
      {
        positionEntityId: "p1",
        jobEntityId: "j1",
        validFrom: "2020-01-01",
        validTo: null,
        positionTitle: "Position One",
        jobTitle: "Job One",
      },
    ]),
    baseMaps(),
  );
  assert.equal(issues.length, 0);
});