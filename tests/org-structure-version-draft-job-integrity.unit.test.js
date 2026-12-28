import assert from "node:assert/strict";
import test from "node:test";
import { collectSnapshotJobStructuralCriticalIssues } from "../src/modules/org-structure-version/org-structure-version-draft-job.validation.js";
import { detectEntityHierarchyCycle } from "../src/modules/org-structure-version/org-structure-version-hierarchy-cycle.util.js";

const emptyContent = () => ({
  jobFamilies: [],
  jobLevels: [],
  jobs: [],
});

test("collectSnapshot issues empty for valid job graph", () => {
  const content = {
    jobFamilies: [{ entityId: "f1", parentEntityId: null, name: "F1" }],
    jobLevels: [{ entityId: "l1", name: "L1" }],
    jobs: [
      {
        entityId: "j1",
        parentJobEntityId: null,
        jobFamilyEntityId: "f1",
        jobLevelEntityId: "l1",
        title: "Job",
      },
    ],
  };
  assert.equal(collectSnapshotJobStructuralCriticalIssues(content).length, 0);
});

test("collectSnapshot detects job hierarchy cycle", () => {
  const content = {
    ...emptyContent(),
    jobs: [
      { entityId: "a", parentJobEntityId: "b", title: "A" },
      { entityId: "b", parentJobEntityId: "a", title: "B" },
    ],
  };
  const issues = collectSnapshotJobStructuralCriticalIssues(content);
  assert.ok(issues.some((row) => row.kind === "JOB_HIERARCHY_CYCLE"));
});

test("collectSnapshot detects broken parent job reference", () => {
  const content = {
    ...emptyContent(),
    jobs: [{ entityId: "j1", parentJobEntityId: "missing", title: "J" }],
  };
  const issues = collectSnapshotJobStructuralCriticalIssues(content);
  assert.ok(issues.some((row) => row.kind === "SNAPSHOT_BROKEN_JOB_PARENT"));
});

test("collectSnapshot detects broken job family reference on job", () => {
  const content = {
    ...emptyContent(),
    jobs: [{ entityId: "j1", jobFamilyEntityId: "nf", title: "J" }],
  };
  const issues = collectSnapshotJobStructuralCriticalIssues(content);
  assert.ok(issues.some((row) => row.kind === "SNAPSHOT_BROKEN_JOB_FAMILY_REF"));
});

test("detectEntityHierarchyCycle matches job parent chain shape", () => {
  const cycle = detectEntityHierarchyCycle([
    { entityId: "x", parentEntityId: "y" },
    { entityId: "y", parentEntityId: "x" },
  ]);
  assert.equal(cycle, true);
  const ok = detectEntityHierarchyCycle([
    { entityId: "root", parentEntityId: null },
    { entityId: "child", parentEntityId: "root" },
  ]);
  assert.equal(ok, false);
});