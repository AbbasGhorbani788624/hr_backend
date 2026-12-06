import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PROFILE_SNAPSHOT_SCHEMA_VERSION,
  bootstrapPerformanceGoalsFromSnapshotGoals,
  buildEvaluationProfileSnapshot,
  captureAssignmentProfileSnapshot,
} from "../src/modules/evaluations/evaluation-profile-snapshot.service.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const cycleId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const assignmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const employeeId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const actorUserId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const lockedRow = (overrides = {}) => ({
  id: assignmentId,
  company_id: companyId,
  cycle_id: cycleId,
  evaluatee_employee_id: employeeId,
  evaluator_employee_id: employeeId,
  evaluatee_position_assignment_id: null,
  status: "PENDING",
  snapshot: overrides.snapshot ?? null,
  cycle_company_id: companyId,
  start_date: new Date("2024-01-01"),
  end_date: new Date("2024-12-31"),
  cycle_status: "ACTIVE",
  ...overrides,
});

const makeTx = (row, extras = {}) => ({
  $queryRaw: async () => [row],
  evaluationAssignment: {
    update: extras.update ?? (async ({ data }) => ({ id: assignmentId, snapshot: data.snapshot })),
  },
  auditLog: { create: async (payload) => payload },
  performanceGoal: extras.performanceGoal ?? {
    findFirst: async () => null,
    create: async (payload) => ({ id: "g1", ...payload.data }),
    count: async () => 0,
  },
  ...extras,
});

const wrapPrisma = (tx) => ({
  $transaction: async (fn) => fn(tx),
});

test("buildEvaluationProfileSnapshot stores schema version and warnings", () => {
  const payload = buildEvaluationProfileSnapshot(
    {
      context: {},
      goals: [],
      competencies: [{ profileId: null, data: { id: "line-1" } }],
      entityProfiles: [],
      employeeHumanInput: { sections: [] },
    },
    { actorUserId, asOfDate: "2024-06-01" },
  );

  assert.equal(payload.schemaVersion, PROFILE_SNAPSHOT_SCHEMA_VERSION);
  assert.equal(payload.asOfDate, "2024-06-01");
  assert.equal(payload.warnings.length, 1);
});

test("captureAssignmentProfileSnapshot is idempotent with schemaVersion", async () => {
  const existingSnapshot = {
    schemaVersion: PROFILE_SNAPSHOT_SCHEMA_VERSION,
    capturedAt: "2020-01-01T00:00:00.000Z",
    profileResolution: { context: { marker: "frozen" } },
  };
  const tx = makeTx(lockedRow({ snapshot: existingSnapshot }));
  const result = await captureAssignmentProfileSnapshot(wrapPrisma(tx), {
    companyId,
    assignmentId,
    actorUserId,
  });
  assert.equal(result.idempotent, true);
  assert.deepEqual(result.snapshot, existingSnapshot);
});

test("captureAssignmentProfileSnapshot is idempotent for legacy capturedAt blob", async () => {
  const legacy = { capturedAt: "2019-01-01", profileResolution: { context: { x: 1 } } };
  const tx = makeTx(lockedRow({ snapshot: legacy }));
  const result = await captureAssignmentProfileSnapshot(wrapPrisma(tx), {
    companyId,
    assignmentId,
    actorUserId,
  });
  assert.equal(result.idempotent, true);
});

test("captureAssignmentProfileSnapshot rejects invalid position-job link", async () => {
  const resolvePrisma = {
    userCompanyRole: {
      findFirst: async ({ where }) =>
        where.role?.is?.code === "COMPANY_ADMIN" ? { id: "admin" } : { id: "m" },
    },
    userPositionScope: { findFirst: async () => null },
    employee: {
      findFirst: async () => ({
        id: employeeId,
        companyId,
        person: { firstName: "A", lastName: "B", user: { id: actorUserId } },
        company: { id: companyId, name: "Co", code: "C1" },
      }),
    },
    employeePositionAssignment: {
      findMany: async () => [
        {
          id: "pos-1",
          positionId: "p1",
          workDepartmentId: null,
          assignmentType: "PRIMARY",
          startDate: new Date("2020-01-01"),
          endDate: null,
          status: "ACTIVE",
          deletedAt: null,
          position: { id: "p1", departmentId: "d1" },
        },
      ],
    },
    employeeJobAssignment: {
      findMany: async () => [
        {
          id: "job-1",
          jobId: "j1",
          startDate: new Date("2020-01-01"),
          endDate: null,
          status: "ACTIVE",
          job: { id: "j1", title: "J" },
        },
      ],
    },
    positionJobRequirement: { findMany: async () => [] },
    department: { findFirst: async () => null },
    entityProfile: { findMany: async () => [] },
    performanceGoalDefinition: { findMany: async () => [] },
    goalAlignment: { findMany: async () => [] },
    departmentCompetency: { findMany: async () => [] },
    positionCompetency: { findMany: async () => [] },
    jobCompetency: { findMany: async () => [] },
    companyCompetency: { findMany: async () => [] },
    personCompetency: { findMany: async () => [] },
    departmentCompetencyPropagation: { findMany: async () => [] },
    position: { findFirst: async () => ({ id: "p1", departmentId: "d1" }) },
    employeeProfile: { findFirst: async () => ({ id: "ep", sections: [] }) },
  };

  const tx = {
    ...resolvePrisma,
    $queryRaw: async () => [lockedRow({ snapshot: null })],
  };
  const prisma = { $transaction: async (fn) => fn(tx) };

  await assert.rejects(
    () =>
      captureAssignmentProfileSnapshot(prisma, {
        companyId,
        assignmentId,
        actorUserId,
      }),
    (error) => error.code === "PROFILE_SNAPSHOT_FORBIDDEN",
  );
});

test("captureAssignmentProfileSnapshot rejects NOT_APPLICABLE without explicit flag", async () => {
  const resolvePrisma = {
    userCompanyRole: {
      findFirst: async ({ where }) =>
        where.role?.is?.code === "COMPANY_ADMIN" ? { id: "admin" } : { id: "m" },
    },
    userPositionScope: { findFirst: async () => null },
    employee: {
      findFirst: async () => ({
        id: employeeId,
        companyId,
        person: { firstName: "A", lastName: "B", user: { id: actorUserId } },
        company: { id: companyId, name: "Co", code: "C1" },
      }),
    },
    employeePositionAssignment: { findMany: async () => [] },
    employeeJobAssignment: { findMany: async () => [] },
    entityProfile: { findMany: async () => [] },
    performanceGoalDefinition: { findMany: async () => [] },
    goalAlignment: { findMany: async () => [] },
    departmentCompetency: { findMany: async () => [] },
    positionCompetency: { findMany: async () => [] },
    jobCompetency: { findMany: async () => [] },
    companyCompetency: { findMany: async () => [] },
    personCompetency: { findMany: async () => [] },
    departmentCompetencyPropagation: { findMany: async () => [] },
    position: { findFirst: async () => null },
    employeeProfile: { findFirst: async () => ({ id: "ep", sections: [] }) },
  };

  const tx = {
    ...resolvePrisma,
    $queryRaw: async () => [lockedRow({ snapshot: null })],
  };
  const prisma = { $transaction: async (fn) => fn(tx) };

  await assert.rejects(
    () =>
      captureAssignmentProfileSnapshot(prisma, {
        companyId,
        assignmentId,
        actorUserId,
      }),
    (error) => error.code === "PROFILE_SNAPSHOT_NOT_APPLICABLE",
  );
});

test("bootstrapPerformanceGoalsFromSnapshotGoals skips only existing definitions", async () => {
  const defA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const createdIds = [];
  const tx = {
    performanceGoal: {
      findFirst: async ({ where }) =>
        where.goalDefinitionId === defA ? { id: "existing" } : null,
      create: async ({ data }) => {
        createdIds.push(data.goalDefinitionId);
        return { id: "new", ...data };
      },
    },
  };

  const result = await bootstrapPerformanceGoalsFromSnapshotGoals(tx, {
    companyId,
    cycleId,
    employeeId,
    positionAssignmentId: null,
    assignmentId,
    goals: [
      {
        data: { id: defA, title: "A" },
        source: "MANAGER",
        profileId: "p1",
        scope: "COMPANY",
        ownerId: companyId,
        profileVersion: 1,
        relationshipType: "DIRECT",
      },
      {
        data: { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01", title: "B" },
        source: "MANAGER",
        profileId: "p1",
        scope: "COMPANY",
        ownerId: companyId,
        profileVersion: 1,
        relationshipType: "DIRECT",
      },
    ],
    createdById: actorUserId,
  });

  assert.equal(result.created.length, 1);
  assert.equal(result.skipped.length, 1);
  assert.equal(createdIds.length, 1);
});

test("force snapshot blocked when assignment is SUBMITTED", async () => {
  const existingSnapshot = {
    schemaVersion: 1,
    capturedAt: "2020-01-01",
    profileResolution: {},
  };
  const tx = makeTx(
    lockedRow({ snapshot: existingSnapshot, status: "SUBMITTED" }),
  );
  await assert.rejects(
    () =>
      captureAssignmentProfileSnapshot(wrapPrisma(tx), {
        companyId,
        assignmentId,
        actorUserId,
        force: true,
      }),
    (error) => error.code === "SNAPSHOT_FORCE_LIFECYCLE_BLOCKED",
  );
});