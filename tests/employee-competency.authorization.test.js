import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertEmployeeCompetencyActor,
  EMPLOYEE_COMPETENCY_ACTIONS,
} from "../src/modules/employee-competencies/employee-competency.authorization.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";

const makeTx = ({ roleCode = null, permissions = [], tenant = true } = {}) => ({
  userCompanyRole: {
    findFirst: async ({ where }) => {
      if (where.role?.is?.code === "COMPANY_ADMIN") {
        return roleCode === "COMPANY_ADMIN" ? { id: "r" } : null;
      }
      if (!tenant) return null;
      if (where.userId && where.companyId) {
        return { id: "r" };
      }
      return null;
    },
  },
  userPositionScope: {
    findFirst: async () => (tenant ? { id: "s" } : null),
  },
  rolePermission: {
    findFirst: async ({ where }) => {
      if (roleCode === "COMPANY_ADMIN") return { id: "g" };
      const code = where.permission?.code;
      return permissions.includes(code) ? { id: "g" } : null;
    },
  },
});

test("HR with employee_competencies.approve can approve", async () => {
  const tx = makeTx({
    permissions: [PERMISSIONS.EMPLOYEE_COMPETENCIES_APPROVE],
  });
  await assert.doesNotReject(() =>
    assertEmployeeCompetencyActor(tx, {
      userId,
      companyId,
      action: EMPLOYEE_COMPETENCY_ACTIONS.APPROVE,
    }),
  );
});

test("user without grants is forbidden", async () => {
  const tx = makeTx({ permissions: [] });
  await assert.rejects(
    () =>
      assertEmployeeCompetencyActor(tx, {
        userId,
        companyId,
        action: EMPLOYEE_COMPETENCY_ACTIONS.READ,
      }),
    (error) => error.code === "FORBIDDEN",
  );
});