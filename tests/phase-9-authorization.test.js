import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GOAL_DEFINITION_ACTIONS,
  assertEntityProfileCreateActor,
  assertGoalDefinitionActor,
  assertTenantCompanyGate,
} from "../src/modules/goal-definitions/goal-definition.authorization.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";

const companyId = "11111111-1111-4111-8111-111111111111";

const makeGoalAuthTx = ({ permissions = [], roleCode = null, scopes = [] }) => ({
  userCompanyRole: {
    findFirst: async ({ where }) => {
      if (
        where.role?.is?.code === "COMPANY_ADMIN" &&
        where.role?.is?.companyId === null
      ) {
        return roleCode === "COMPANY_ADMIN" ? { id: "admin" } : null;
      }
      if (where.role?.is?.code === "SUPER_ADMIN") {
        return null;
      }
      if (where.company?.is?.isActive === false) {
        return null;
      }
      if (where.userId && where.companyId && where.company?.is?.isActive) {
        return roleCode && roleCode !== "COMPANY_ADMIN" ? { id: "role" } : null;
      }
      return null;
    },
  },
  rolePermission: {
    findFirst: async ({ where }) => {
      if (roleCode === "COMPANY_ADMIN") {
        return { id: "grant" };
      }
      const code = where.permission?.code;
      if (code && permissions.includes(code)) {
        return { id: "grant" };
      }
      return null;
    },
  },
  userPositionScope: {
    findFirst: async ({ where }) => {
      if (where.company?.is?.isActive === false) {
        return null;
      }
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
  user: { findUnique: async () => null },
  employeePositionAssignment: { findMany: async () => [] },
  positionPermission: { findMany: async () => [] },
  position: { findFirst: async () => null },
  department: { findFirst: async () => null },
  positionRelation: { findMany: async () => [] },
});

test("tenant gate denies user without active company membership", async () => {
  const tx = {
    userCompanyRole: {
      findFirst: async () => null,
    },
    userPositionScope: {
      findFirst: async () => null,
    },
  };

  await assert.rejects(
    () => assertTenantCompanyGate(tx, "user-1", companyId),
    (error) => error.code === "FORBIDDEN",
  );
});

test("entity profile create denied without company scope write permission", async () => {
  await assert.rejects(
    () =>
      assertEntityProfileCreateActor(makeGoalAuthTx({ permissions: [] }), {
        userId: "user-1",
        companyId,
        scope: "COMPANY",
        owner: {},
      }),
    (error) => error.code === "FORBIDDEN",
  );
});

test("entity profile create allowed with company scope permission", async () => {
  await assert.doesNotReject(() =>
    assertEntityProfileCreateActor(
      makeGoalAuthTx({
        permissions: [PERMISSIONS.GOALS_DEFINITIONS_SCOPE_COMPANY],
      }),
      {
        userId: "hr",
        companyId,
        scope: "COMPANY",
        owner: {},
      },
    ),
  );
});

test("custom role with job scope write can mutate JOB entity profile", async () => {
  const profile = {
    id: "p1",
    companyId,
    status: "DRAFT",
    scope: "JOB",
    departmentId: null,
    positionId: null,
    jobId: "job-1",
    employeeId: null,
    sections: [{ sectionType: "PERFORMANCE" }],
  };

  await assert.doesNotReject(() =>
    assertGoalDefinitionActor(
      makeGoalAuthTx({
        permissions: [
          PERMISSIONS.GOALS_DEFINITIONS_WRITE,
          PERMISSIONS.GOALS_DEFINITIONS_SCOPE_JOB,
        ],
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