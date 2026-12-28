import assert from "node:assert/strict";
import test from "node:test";
import {
  buildApplyPlan,
  detectSnapshotOperationalPrimaryManagerConflicts,
} from "../src/modules/org-structure-version/org-structure-version-publish-preflight.service.js";

const emptyContent = () => ({
  orgLevels: [],
  jobFamilies: [],
  jobLevels: [],
  jobs: [],
  departments: [],
  positions: [],
  positionRelations: [],
  positionJobLinks: [],
});

const emptyLiveApply = () => ({
  liveJobLevelIds: [],
  activeOrgLevelIds: [],
  activeJobFamilyIds: [],
  activeJobIds: [],
  activeDepartmentIds: [],
  activePositionIds: [],
  activeRelationIdsOnEffectiveDate: [],
});

test("detectSnapshotOperationalPrimaryManagerConflicts: two operational parents for one child", () => {
  const relations = [
    {
      entityId: "r1",
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "ACTIVE",
      startDate: "2020-01-01",
      endDate: null,
      childPositionEntityId: "child-x",
      parentPositionEntityId: "parent-1",
    },
    {
      entityId: "r2",
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "ACTIVE",
      startDate: "2021-01-01",
      endDate: null,
      childPositionEntityId: "child-x",
      parentPositionEntityId: "parent-2",
    },
  ];
  const conflicts = detectSnapshotOperationalPrimaryManagerConflicts(
    relations,
    "2024-06-01",
  );
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].childPositionEntityId, "child-x");
  assert.equal(conflicts[0].conflictingParents.length, 2);
});

test("detectSnapshotOperationalPrimaryManagerConflicts: order independent", () => {
  const relations = [
    {
      entityId: "z",
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "ACTIVE",
      startDate: "2020-01-01",
      endDate: null,
      childPositionEntityId: "c",
      parentPositionEntityId: "p2",
    },
    {
      entityId: "a",
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "ACTIVE",
      startDate: "2019-01-01",
      endDate: null,
      childPositionEntityId: "c",
      parentPositionEntityId: "p1",
    },
  ];
  const forward = detectSnapshotOperationalPrimaryManagerConflicts(
    relations,
    "2024-01-01",
  );
  const reversed = detectSnapshotOperationalPrimaryManagerConflicts(
    [...relations].reverse(),
    "2024-01-01",
  );
  assert.deepEqual(forward, reversed);
});

test("detectSnapshotOperationalPrimaryManagerConflicts: INACTIVE second parent ignored", () => {
  const relations = [
    {
      entityId: "r1",
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "ACTIVE",
      startDate: "2020-01-01",
      endDate: null,
      childPositionEntityId: "child-x",
      parentPositionEntityId: "parent-1",
    },
    {
      entityId: "r2",
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "INACTIVE",
      startDate: "2020-01-01",
      endDate: null,
      childPositionEntityId: "child-x",
      parentPositionEntityId: "parent-2",
    },
  ];
  assert.equal(
    detectSnapshotOperationalPrimaryManagerConflicts(relations, "2024-06-01").length,
    0,
  );
});

test("buildApplyPlan: jobLevels deactivate is always 0", () => {
  const content = {
    ...emptyContent(),
    jobLevels: [{ entityId: "jl-snap-1", name: "Senior" }],
  };
  const plan = buildApplyPlan(content, {
    ...emptyLiveApply(),
    liveJobLevelIds: ["jl-snap-1", "jl-orphan-1", "jl-orphan-2"],
  });

  assert.equal(plan.jobLevels.deactivate, 0);
  assert.equal(plan.jobLevels.added, 0);
  assert.equal(plan.jobLevels.updated, 1);
  assert.equal(plan.jobLevels.orphanedInDatabase, 2);
  assert.ok(plan.jobLevels.policyNote?.includes("غیرفعال"));
});

test("buildApplyPlan: new job level in snapshot counts as added", () => {
  const content = {
    ...emptyContent(),
    jobLevels: [
      { entityId: "new-1", name: "N" },
      { entityId: "ex-1", name: "E" },
    ],
  };
  const plan = buildApplyPlan(content, {
    ...emptyLiveApply(),
    liveJobLevelIds: ["ex-1"],
  });
  assert.equal(plan.jobLevels.added, 1);
  assert.equal(plan.jobLevels.updated, 1);
  assert.equal(plan.jobLevels.deactivate, 0);
});

test("buildApplyPlan: positionRelations documents snapshot ownership policy", () => {
  const plan = buildApplyPlan(emptyContent(), emptyLiveApply());
  assert.ok(plan.positionRelations.policyNote?.includes("MANAGERIAL"));
  assert.ok(plan.positionRelations.policyNote?.includes("REPORTING"));
});

test("buildApplyPlan: positionRelations close uses operational live ids only", () => {
  const content = {
    ...emptyContent(),
    positionRelations: [{ entityId: "rel-in-snap" }],
  };
  const plan = buildApplyPlan(content, {
    ...emptyLiveApply(),
    activeRelationIdsOnEffectiveDate: [
      "rel-in-snap",
      "rel-orphan-active",
      "rel-orphan-inactive-still-in-list",
    ],
  });
  assert.equal(plan.positionRelations.upsert, 1);
  assert.equal(plan.positionRelations.close, 2);
});

test("buildApplyPlan: deactivate counts only active live ids not in snapshot", () => {
  const content = {
    ...emptyContent(),
    orgLevels: [{ entityId: "in-snap", name: "A" }],
  };
  const plan = buildApplyPlan(content, {
    ...emptyLiveApply(),
    activeOrgLevelIds: ["in-snap", "active-orphan"],
  });
  assert.equal(plan.orgLevels.deactivate, 1);
  assert.equal(plan.orgLevels.upsert, 1);
});

test("buildApplyPlan: positionJobLinks upsert and close for managed pairs", () => {
  const content = {
    ...emptyContent(),
    positionJobLinks: [
      {
        positionEntityId: "p1",
        jobEntityId: "j1",
        validFrom: "2024-06-01",
        validTo: null,
      },
    ],
  };
  const plan = buildApplyPlan(content, {
    ...emptyLiveApply(),
    positionJobRequirements: [
      {
        positionId: "p1",
        jobId: "j1",
        validFrom: "2020-01-01",
        validTo: null,
        activeOnEffectiveDate: true,
      },
    ],
  });
  assert.equal(plan.positionJobLinks.upsert, 1);
  assert.equal(plan.positionJobLinks.close, 1);
});