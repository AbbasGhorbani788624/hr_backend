import test from "node:test";
import assert from "node:assert/strict";
import {
  expandDepartmentEntityIdsWithAncestors,
  expandJobDependencyEntityIds,
} from "../src/modules/org-structure-version/org-structure-version-import.util.js";

test("expandDepartmentEntityIdsWithAncestors includes parent chain", () => {
  const departments = [
    { entityId: "root", parentEntityId: null },
    { entityId: "child", parentEntityId: "root" },
    { entityId: "leaf", parentEntityId: "child" },
  ];
  const expanded = expandDepartmentEntityIdsWithAncestors(departments, ["leaf"]);
  assert.deepEqual(new Set(expanded), new Set(["leaf", "child", "root"]));
});

test("expandJobDependencyEntityIds pulls family and parent job", () => {
  const jobs = [
    { entityId: "j1", jobFamilyEntityId: "f1", jobLevelEntityId: "l1", parentJobEntityId: "j0" },
    { entityId: "j0", jobFamilyEntityId: null, jobLevelEntityId: null, parentJobEntityId: null },
  ];
  const families = [{ entityId: "f1", parentEntityId: null }];
  const levels = [{ entityId: "l1" }];
  const result = expandJobDependencyEntityIds(jobs, families, levels, ["j1"]);
  assert.ok(result.jobEntityIds.includes("j1"));
  assert.ok(result.jobEntityIds.includes("j0"));
  assert.ok(result.jobFamilyEntityIds.includes("f1"));
  assert.ok(result.jobLevelEntityIds.includes("l1"));
});