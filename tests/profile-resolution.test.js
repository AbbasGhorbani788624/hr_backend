import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isAssignmentActiveOnDate,
  resolvePrimaryJobAssignment,
  resolvePrimaryPositionAssignment,
} from "../src/modules/profile-resolution/assignment-resolution.js";
import {
  POSITION_JOB_REQUIREMENT_SNAPSHOT_POLICY,
  resolveEmployeeProfile,
} from "../src/modules/profile-resolution/profile-resolution.service.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const employeeId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const positionId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const jobId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const deptId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const actorUserId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

test("isAssignmentActiveOnDate respects open-ended ranges", () => {
  assert.equal(
    isAssignmentActiveOnDate(
      { startDate: new Date("2020-01-01"), endDate: null },
      "2024-06-01",
    ),
    true,
  );
  assert.equal(
    isAssignmentActiveOnDate(
      { startDate: new Date("2020-01-01"), endDate: new Date("2020-12-31") },
      "2024-06-01",
    ),
    false,
  );
});

test("resolvePrimaryPositionAssignment tie-break prefers PRIMARY assignmentType", async () => {
  const prisma = {
    employeePositionAssignment: {
      findMany: async () => [
        {
          id: "a2",
          positionId,
          workDepartmentId: null,
          assignmentType: "TEMPORARY",
          startDate: new Date("2020-01-01"),
          endDate: null,
          position: { id: positionId, departmentId: deptId },
        },
        {
          id: "a1",
          positionId,
          workDepartmentId: null,
          assignmentType: "PRIMARY",
          startDate: new Date("2020-01-01"),
          endDate: null,
          position: { id: positionId, departmentId: deptId },
        },
      ],
    },
  };

  const chosen = await resolvePrimaryPositionAssignment(prisma, {
    companyId,
    employeeId,
    asOfDate: "2024-01-01",
  });
  assert.equal(chosen.id, "a1");
});

test("resolvePrimaryPositionAssignment breaks final tie by assignment id", async () => {
  const prisma = {
    employeePositionAssignment: {
      findMany: async () => [
        {
          id: "b2",
          positionId,
          assignmentType: "PRIMARY",
          startDate: new Date("2020-01-01"),
          endDate: null,
          position: { id: positionId, departmentId: deptId },
        },
        {
          id: "a1",
          positionId,
          assignmentType: "PRIMARY",
          startDate: new Date("2020-01-01"),
          endDate: null,
          position: { id: positionId, departmentId: deptId },
        },
      ],
    },
  };

  const chosen = await resolvePrimaryPositionAssignment(prisma, {
    companyId,
    employeeId,
    asOfDate: "2024-01-01",
  });
  assert.equal(chosen.id, "a1");
});

test("resolveEmployeeProfile excludes DRAFT goals and uses work department", async () => {
  const activeProfileId = "p-active";
  const draftProfileId = "p-draft";

  const prisma = {
    userCompanyRole: {
      findFirst: async () => ({ id: "r1" }),
    },
    userPositionScope: { findFirst: async () => null },
    user: {
      findUnique: async () => ({
        person: { employee: { id: employeeId, companyId } },
      }),
    },
    employee: {
      findFirst: async () => ({
        id: employeeId,
        companyId,
        person: { firstName: "Ali", lastName: "A", user: { id: actorUserId } },
        company: { id: companyId, name: "Co", code: "C1" },
      }),
    },
    employeePositionAssignment: {
      findMany: async () => [
        {
          id: "pos-asg",
          positionId,
          workDepartmentId: deptId,
          assignmentType: "PRIMARY",
          startDate: new Date("2020-01-01"),
          endDate: null,
          position: {
            id: positionId,
            departmentId: "other-dept",
            title: "Dev",
            positionCode: "DEV",
          },
        },
      ],
    },
    employeeJobAssignment: {
      findMany: async () => [
        {
          id: "job-asg",
          jobId,
          startDate: new Date("2020-01-01"),
          endDate: null,
          job: { id: jobId, code: "J1", title: "Engineer" },
        },
      ],
    },
    positionJobRequirement: {
      findMany: async () => [
        {
          id: "link",
          validFrom: new Date("2000-01-01"),
          validTo: null,
          isPrimary: true,
        },
      ],
    },
    department: {
      findFirst: async ({ where }) =>
        where.id === deptId ? { id: deptId, name: "Unit B", code: "B" } : null,
    },
    entityProfile: {
      findMany: async () => [
        {
          id: activeProfileId,
          version: 2,
          scope: "DEPARTMENT",
          status: "ACTIVE",
          companyId,
          departmentId: deptId,
          positionId: null,
          jobId: null,
          employeeId: null,
        },
        {
          id: draftProfileId,
          version: 1,
          scope: "EMPLOYEE",
          status: "DRAFT",
          companyId,
          departmentId: null,
          positionId: null,
          jobId: null,
          employeeId,
        },
      ],
    },
    performanceGoalDefinition: {
      findMany: async ({ where }) => {
        if (where.profileId?.in?.includes(activeProfileId)) {
          return [
            {
              id: "g1",
              profileId: activeProfileId,
              title: "Goal A",
              description: null,
              measurementMethod: null,
              targetValue: null,
              unit: null,
              weight: null,
              priority: 1,
              sortOrder: 0,
              source: "ADMIN",
              status: "ACTIVE",
              profile: {
                id: activeProfileId,
                version: 2,
                status: "ACTIVE",
                scope: "DEPARTMENT",
                companyId,
                departmentId: deptId,
                positionId: null,
                jobId: null,
                employeeId: null,
              },
            },
            {
              id: "g-draft",
              profileId: activeProfileId,
              title: "Draft goal",
              description: null,
              measurementMethod: null,
              targetValue: null,
              unit: null,
              weight: null,
              priority: 2,
              sortOrder: 1,
              source: "ADMIN",
              status: "DRAFT",
              profile: {
                id: activeProfileId,
                version: 2,
                status: "ACTIVE",
                scope: "DEPARTMENT",
                companyId,
                departmentId: deptId,
                positionId: null,
                jobId: null,
                employeeId: null,
              },
            },
          ];
        }
        return [];
      },
    },
    goalAlignment: { findMany: async () => [] },
    departmentCompetency: { findMany: async () => [] },
    positionCompetency: { findMany: async () => [] },
    jobCompetency: { findMany: async () => [] },
    companyCompetency: { findMany: async () => [] },
    personCompetency: { findMany: async () => [] },
    departmentCompetencyPropagation: { findMany: async () => [] },
    position: {
      findFirst: async () => ({ id: positionId, departmentId: "other-dept" }),
    },
    employeeProfile: {
      findFirst: async () => ({ id: "ep1", sections: [] }),
    },
  };

  const result = await resolveEmployeeProfile(prisma, {
    companyId,
    employeeId,
    actorUserId,
    asOfDate: "2024-06-01",
  });

  assert.equal(result.context.workDepartmentId, deptId);
  assert.equal(result.goals.length, 1);
  assert.equal(result.goals[0].data.id, "g1");
  assert.equal(result.goals[0].relationshipType, "DIRECT");
  assert.equal(
    result.entityProfiles.some((profile) => profile.profileId === draftProfileId),
    false,
  );
  assert.equal(result.context.positionJobRequirementStatus, "VALID");
  assert.equal(
    result.context.positionJobRequirementSnapshotPolicy,
    POSITION_JOB_REQUIREMENT_SNAPSHOT_POLICY.VALID,
  );
});

test("resolveEmployeeProfile picks superseded entity profile for past asOfDate", async () => {
  const oldProfileId = "p-old";
  const newProfileId = "p-new";

  const prisma = {
    userCompanyRole: { findFirst: async () => ({ id: "r1" }) },
    userPositionScope: { findFirst: async () => null },
    user: {
      findUnique: async () => ({
        person: { employee: { id: employeeId, companyId } },
      }),
    },
    employee: {
      findFirst: async () => ({
        id: employeeId,
        companyId,
        person: { firstName: "Ali", lastName: "A", user: { id: actorUserId } },
        company: { id: companyId, name: "Co", code: "C1" },
      }),
    },
    employeePositionAssignment: { findMany: async () => [] },
    employeeJobAssignment: { findMany: async () => [] },
    entityProfile: {
      findMany: async () => [
        {
          id: oldProfileId,
          version: 1,
          scope: "COMPANY",
          status: "SUPERSEDED",
          companyId,
          departmentId: null,
          positionId: null,
          jobId: null,
          employeeId: null,
          effectiveFrom: null,
          effectiveTo: null,
          activatedAt: new Date("2024-01-01"),
        },
        {
          id: newProfileId,
          version: 2,
          scope: "COMPANY",
          status: "ACTIVE",
          companyId,
          departmentId: null,
          positionId: null,
          jobId: null,
          employeeId: null,
          effectiveFrom: null,
          effectiveTo: null,
          activatedAt: new Date("2024-07-01"),
        },
      ],
    },
    performanceGoalDefinition: { findMany: async () => [] },
    goalAlignment: { findMany: async () => [] },
    departmentCompetency: { findMany: async () => [] },
    positionCompetency: { findMany: async () => [] },
    jobCompetency: { findMany: async () => [] },
    companyCompetency: { findMany: async () => [] },
    personCompetency: { findMany: async () => [] },
    departmentCompetencyPropagation: { findMany: async () => [] },
    position: { findFirst: async () => null },
    employeeProfile: { findFirst: async () => ({ id: "ep1", sections: [] }) },
  };

  const past = await resolveEmployeeProfile(prisma, {
    companyId,
    employeeId,
    actorUserId,
    asOfDate: "2024-03-01",
  });
  assert.equal(past.entityProfiles[0]?.profileId, oldProfileId);

  const present = await resolveEmployeeProfile(prisma, {
    companyId,
    employeeId,
    actorUserId,
    asOfDate: "2024-08-01",
  });
  assert.equal(present.entityProfiles[0]?.profileId, newProfileId);
});

test("resolveEmployeeProfile allows actor employee self read", async () => {
  const prisma = {
    userCompanyRole: { findFirst: async () => ({ id: "emp-role" }) },
    userPositionScope: { findFirst: async () => null },
    user: {
      findUnique: async () => ({
        person: { employee: { id: employeeId, companyId } },
      }),
    },
    employee: {
      findFirst: async () => ({
        id: employeeId,
        companyId,
        person: { firstName: "Ali", lastName: "A", user: { id: actorUserId } },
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
    employeeProfile: { findFirst: async () => ({ id: "ep1", sections: [] }) },
  };

  await assert.doesNotReject(() =>
    resolveEmployeeProfile(prisma, {
      companyId,
      employeeId,
      actorUserId,
      asOfDate: "2024-06-01",
    }),
  );
});