import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GOAL_DEFINITION_ACTIONS,
  assertGoalDefinitionActor,
  assertHasPerformanceSection,
} from "../src/modules/goal-definitions/goal-definition.authorization.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";
import { assertApprovableEntityProfile } from "../src/modules/goal-definitions/goal-definition.validation.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const departmentId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const managerPositionId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const managerEmployeeId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const profileCompany = {
  id: "p1",
  companyId,
  status: "DRAFT",
  scope: "COMPANY",
  departmentId: null,
  positionId: null,
  jobId: null,
  employeeId: null,
  sections: [{ sectionType: "PERFORMANCE" }],
};

const makeTx = ({
  roleCode = null,
  permissions = [],
  scopes = [],
  departmentManager = null,
}) => ({
  userCompanyRole: {
    findFirst: async ({ where }) => {
      if (
        where.role?.is?.code === "COMPANY_ADMIN" &&
        where.role?.is?.companyId === null
      ) {
        return roleCode === "COMPANY_ADMIN" ? { id: "role" } : null;
      }
      if (where.role?.is?.code === "SUPER_ADMIN") {
        return null;
      }
      if (where.userId && where.companyId) {
        return roleCode ? { id: "role" } : null;
      }
      return null;
    },
  },
  rolePermission: {
    findFirst: async ({ where }) => {
      const code = where.permission?.code;
      if (roleCode === "COMPANY_ADMIN") {
        return { id: "grant" };
      }
      if (code && permissions.includes(code)) {
        return { id: "grant" };
      }
      return null;
    },
  },
  userPositionScope: {
    findFirst: async ({ where }) => {
      const match = scopes.find(
        (scope) =>
          scope.userId === where.userId &&
          scope.companyId === where.companyId &&
          (!where.departmentId || scope.departmentId === where.departmentId) &&
          (!where.positionId || scope.positionId === where.positionId) &&
          (!where.scopeType || scope.scopeType === where.scopeType),
      );
      return match ? { id: "scope" } : null;
    },
    findMany: async () => [],
  },
  positionPermission: { findMany: async () => [] },
  position: {
    findFirst: async () => ({ departmentId }),
  },
  department: {
    findFirst: async () =>
      departmentManager === null
        ? null
        : {
            managerPositionId:
              departmentManager.managerPositionId !== undefined
                ? departmentManager.managerPositionId
                : managerPositionId,
          },
  },
  employeePositionAssignment: {
    findMany: async () =>
      departmentManager?.assignments ??
      (departmentManager
        ? [
            {
              id: "asg1",
              employeeId: managerEmployeeId,
              positionId: managerPositionId,
              assignmentType: "PRIMARY",
              startDate: new Date("2020-01-01"),
              endDate: null,
              employee: {
                id: managerEmployeeId,
                person: { firstName: "M", lastName: "G" },
              },
            },
          ]
        : []),
  },
  user: {
    findUnique: async ({ where }) => {
      if (departmentManager?.linkedUserId === where.id) {
        return {
          person: {
            employee: { id: managerEmployeeId, companyId },
          },
        };
      }
      return null;
    },
  },
});

test("COMPANY scope write requires COMPANY_ADMIN or scope.company permission", async () => {
  await assert.rejects(
    () =>
      assertGoalDefinitionActor(
        makeTx({ permissions: [PERMISSIONS.GOALS_DEFINITIONS_WRITE] }),
        {
          userId: "hr",
          companyId,
          profile: profileCompany,
          action: GOAL_DEFINITION_ACTIONS.WRITE,
        },
      ),
    (error) => error.code === "FORBIDDEN",
  );

  await assert.doesNotReject(() =>
    assertGoalDefinitionActor(makeTx({ roleCode: "COMPANY_ADMIN" }), {
      userId: "admin",
      companyId,
      profile: profileCompany,
      action: GOAL_DEFINITION_ACTIONS.WRITE,
    }),
  );

  await assert.doesNotReject(() =>
    assertGoalDefinitionActor(
      makeTx({ permissions: [PERMISSIONS.GOALS_DEFINITIONS_SCOPE_COMPANY] }),
      {
        userId: "scoped",
        companyId,
        profile: profileCompany,
        action: GOAL_DEFINITION_ACTIONS.WRITE,
      },
    ),
  );
});

test("DEPARTMENT scope write allows permission or department scope", async () => {
  const profile = {
    ...profileCompany,
    scope: "DEPARTMENT",
    departmentId,
  };

  await assert.doesNotReject(() =>
    assertGoalDefinitionActor(
      makeTx({ permissions: [PERMISSIONS.GOALS_DEFINITIONS_WRITE] }),
      {
        userId: "hr",
        companyId,
        profile,
        action: GOAL_DEFINITION_ACTIONS.WRITE,
      },
    ),
  );

  const tx = makeTx({
    permissions: [],
    scopes: [
      {
        userId: "mgr",
        companyId,
        departmentId,
        scopeType: "DEPARTMENT",
      },
    ],
    departmentManager: { linkedUserId: "mgr" },
  });

  await assert.doesNotReject(() =>
    assertGoalDefinitionActor(tx, {
      userId: "mgr",
      companyId,
      profile,
      action: GOAL_DEFINITION_ACTIONS.WRITE,
    }),
  );
});

test("DEPARTMENT scope write denied without manager seat (scope only)", async () => {
  const profile = {
    ...profileCompany,
    scope: "DEPARTMENT",
    departmentId,
  };

  const tx = makeTx({
    scopes: [
      {
        userId: "mgr",
        companyId,
        departmentId,
        scopeType: "DEPARTMENT",
      },
    ],
    departmentManager: { managerPositionId: null, assignments: [], linkedUserId: "mgr" },
  });

  await assert.rejects(
    () =>
      assertGoalDefinitionActor(tx, {
        userId: "mgr",
        companyId,
        profile,
        action: GOAL_DEFINITION_ACTIONS.WRITE,
      }),
    (error) => error.code === "FORBIDDEN",
  );
});

test("DEPARTMENT permission write allowed without manager (fallback)", async () => {
  const profile = {
    ...profileCompany,
    scope: "DEPARTMENT",
    departmentId,
  };

  await assert.doesNotReject(() =>
    assertGoalDefinitionActor(
      makeTx({
        permissions: [PERMISSIONS.GOALS_DEFINITIONS_WRITE],
        departmentManager: { managerPositionId: null, assignments: [] },
      }),
      {
        userId: "hr",
        companyId,
        profile,
        action: GOAL_DEFINITION_ACTIONS.WRITE,
      },
    ),
  );
});

test("assertHasPerformanceSection rejects profile without PERFORMANCE", () => {
  assert.throws(
    () =>
      assertHasPerformanceSection({
        sections: [{ sectionType: "COMPETENCY" }],
      }),
    (error) => error.code === "ENTITY_PROFILE_PERFORMANCE_SECTION_REQUIRED",
  );
});

test("approve allowed on ACTIVE profile", () => {
  assert.doesNotThrow(() =>
    assertApprovableEntityProfile({
      id: "p",
      status: "ACTIVE",
    }),
  );
});

test("SUBORDINATES scope allows POSITION profile write for child post", async () => {
  const positionId = "99999999-9999-4999-8999-999999999999";
  const managerAnchor = "88888888-8888-4888-8888-888888888888";
  const profile = {
    ...profileCompany,
    scope: "POSITION",
    positionId,
    sections: [{ sectionType: "PERFORMANCE" }],
  };

  const relations = [
    {
      parentPositionId: managerAnchor,
      childPositionId: positionId,
      startDate: new Date("2020-01-01"),
      endDate: null,
    },
  ];

  const tx = {
    ...makeTx({
      scopes: [
        {
          userId: "lead",
          companyId,
          positionId: managerAnchor,
          scopeType: "SUBORDINATES",
        },
      ],
    }),
    positionRelation: {
      findMany: async ({ where }) =>
        relations.filter((row) =>
          where.parentPositionId?.in?.includes(row.parentPositionId),
        ),
    },
    userPositionScope: {
      findFirst: async ({ where }) => {
        const match = [
          {
            userId: "lead",
            companyId,
            positionId: managerAnchor,
            scopeType: "SUBORDINATES",
          },
        ].find(
          (scope) =>
            scope.userId === where.userId &&
            scope.companyId === where.companyId &&
            (!where.positionId || scope.positionId === where.positionId) &&
            (!where.scopeType || scope.scopeType === where.scopeType),
        );
        return match ? { id: "scope" } : null;
      },
      findMany: async ({ where }) =>
        [
          {
            userId: "lead",
            companyId,
            positionId: managerAnchor,
            scopeType: "SUBORDINATES",
          },
        ].filter(
          (scope) =>
            scope.userId === where.userId &&
            scope.companyId === where.companyId &&
            (!where.scopeType || scope.scopeType === where.scopeType),
        ),
    },
  };

  await assert.doesNotReject(() =>
    assertGoalDefinitionActor(tx, {
      userId: "lead",
      companyId,
      profile,
      action: GOAL_DEFINITION_ACTIONS.WRITE,
    }),
  );
});

test("PositionPermission on held seat allows POSITION profile write", async () => {
  const seatId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const profile = {
    ...profileCompany,
    scope: "POSITION",
    positionId: seatId,
  };

  const tx = {
    ...makeTx({}),
    user: {
      findUnique: async () => ({
        person: { employee: { id: "emp-1", companyId } },
      }),
    },
    employeePositionAssignment: {
      findMany: async () => [{ positionId: seatId }],
    },
    positionPermission: {
      findMany: async () => [{ positionId: seatId, scope: "OWN" }],
    },
    position: { findFirst: async () => ({ departmentId }) },
    positionRelation: { findMany: async () => [] },
    userPositionScope: {
      findFirst: async () => null,
      findMany: async () => [],
    },
  };

  await assert.doesNotReject(() =>
    assertGoalDefinitionActor(tx, {
      userId: "seat-holder",
      companyId,
      profile,
      action: GOAL_DEFINITION_ACTIONS.WRITE,
    }),
  );
});

test("approve blocked on SUPERSEDED profile", () => {
  assert.throws(
    () =>
      assertApprovableEntityProfile({
        id: "p",
        status: "SUPERSEDED",
      }),
    (error) => error.code === "ENTITY_PROFILE_FROZEN",
  );
});