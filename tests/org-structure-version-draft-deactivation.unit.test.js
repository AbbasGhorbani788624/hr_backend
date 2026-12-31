import assert from "node:assert/strict";
import test from "node:test";
import {
  applyDraftDepartmentDeactivation,
  assertDraftJobDeactivatable,
  assertDraftPositionDeactivatable,
  countDraftSnapshotPositionActiveDependencies,
} from "../src/modules/org-structure-version/org-structure-version-draft-deactivation.validation.js";

const makeTx = (handlers) => ({
  orgStructureVersionDepartment: {
    count: handlers.departmentCount ?? (async () => 0),
    findMany: handlers.departmentFindMany ?? (async () => []),
  },
  orgStructureVersionPosition: {
    findMany: handlers.positionFindMany ?? (async () => []),
    updateMany: handlers.positionUpdateMany ?? (async () => ({ count: 0 })),
  },
  orgStructureVersionEmployeePositionAssignment: {
    count: handlers.positionAssignmentCount ?? (async () => 0),
  },
  orgStructureVersionPositionRelation: {
    count: handlers.positionRelationCount ?? (async () => 0),
  },
  orgStructureVersionJob: {
    count: handlers.jobCount ?? (async () => 0),
  },
  orgStructureVersionEmployeeJobAssignment: {
    count: handlers.jobAssignmentCount ?? (async () => 0),
  },
});

test("countDraftSnapshotPositionActiveDependencies sums assignment and relation counts", async () => {
  let calls = 0;
  const tx = makeTx({
    positionAssignmentCount: async () => {
      calls += 1;
      return 1;
    },
    positionRelationCount: async () => {
      calls += 1;
      return 0;
    },
    departmentCount: async () => {
      calls += 1;
      return 2;
    },
  });
  const total = await countDraftSnapshotPositionActiveDependencies(tx, {
    companyId: "c",
    versionId: "v",
    positionEntityId: "p",
  });
  assert.equal(total, 3);
  assert.equal(calls, 4);
});

test("assertDraftPositionDeactivatable throws POSITION_HAS_ACTIVE_DEPENDENCIES", async () => {
  const tx = makeTx({
    positionAssignmentCount: async () => 1,
    positionRelationCount: async () => 0,
    departmentCount: async () => 0,
  });
  await assert.rejects(
    () =>
      assertDraftPositionDeactivatable(tx, {
        companyId: "c",
        versionId: "v",
        entityId: "pos",
      }),
    (error) => {
      assert.equal(error.code, "POSITION_HAS_ACTIVE_DEPENDENCIES");
      assert.equal(error.statusCode, 409);
      return true;
    },
  );
});

test("assertDraftJobDeactivatable throws JOB_HAS_ACTIVE_DEPENDENCIES for active child job", async () => {
  const tx = makeTx({
    jobCount: async ({ where }) =>
      where.parentJobEntityId ? 1 : 0,
    jobAssignmentCount: async () => 0,
  });
  await assert.rejects(
    () =>
      assertDraftJobDeactivatable(tx, {
        companyId: "c",
        versionId: "v",
        entityId: "job",
      }),
    (error) => error.code === "JOB_HAS_ACTIVE_DEPENDENCIES",
  );
});

test("applyDraftDepartmentDeactivation blocks when child department is active", async () => {
  const tx = makeTx({
    departmentCount: async () => 1,
  });
  await assert.rejects(
    () =>
      applyDraftDepartmentDeactivation(tx, {
        companyId: "c",
        versionId: "v",
        entityId: "dept",
      }),
    (error) => error.code === "DEPARTMENT_HAS_CHILDREN",
  );
});

test("applyDraftDepartmentDeactivation cascades inactive positions without dependencies", async () => {
  let updatedIds = null;
  const tx = makeTx({
    departmentCount: async ({ where }) =>
      where.parentEntityId ? 0 : 0,
    positionFindMany: async () => [
      { id: "row-1", entityId: "p1", title: "P1" },
    ],
    positionAssignmentCount: async () => 0,
    positionRelationCount: async () => 0,
    positionUpdateMany: async ({ where }) => {
      updatedIds = where.id.in;
      return { count: 1 };
    },
  });
  const result = await applyDraftDepartmentDeactivation(tx, {
    companyId: "c",
    versionId: "v",
    entityId: "dept",
  });
  assert.deepEqual(updatedIds, ["row-1"]);
  assert.equal(result.deactivatedPositionCount, 1);
});

test("applyDraftDepartmentDeactivation blocks when position has snapshot assignment", async () => {
  const tx = makeTx({
    positionFindMany: async () => [
      { id: "row-1", entityId: "p1", title: "پست مشکل‌دار" },
    ],
    positionAssignmentCount: async () => 1,
    positionRelationCount: async () => 0,
    departmentCount: async () => 0,
  });
  await assert.rejects(
    () =>
      applyDraftDepartmentDeactivation(tx, {
        companyId: "c",
        versionId: "v",
        entityId: "dept",
      }),
    (error) => error.code === "DEPARTMENT_HAS_POSITIONS",
  );
});