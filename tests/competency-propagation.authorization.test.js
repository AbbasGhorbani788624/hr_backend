import assert from "node:assert/strict";
import { test } from "node:test";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";
import { assertPropagationActor } from "../src/modules/competency-propagation/department-competency-propagation.authorization.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const departmentId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const makeTx = ({ admin = false, permission = null } = {}) => ({
  userCompanyRole: {
    findFirst: async ({ where }) => {
      if (where.role?.is?.code === "COMPANY_ADMIN") {
        return admin ? { id: "admin" } : null;
      }
      if (where.companyId === companyId) {
        return { id: "member" };
      }
      return null;
    },
  },
  userPositionScope: { findFirst: async () => null },
  rolePermission: {
    findFirst: async ({ where }) => {
      if (permission && where.permission?.code === permission) {
        return { id: "perm" };
      }
      return null;
    },
  },
});

test("assertPropagationActor allows company admin", async () => {
  await assertPropagationActor(makeTx({ admin: true }), {
    userId,
    companyId,
    departmentId,
    action: "write",
  });
});

test("assertPropagationActor allows propagation write permission", async () => {
  await assertPropagationActor(
    makeTx({ permission: PERMISSIONS.COMPETENCY_PROPAGATION_WRITE }),
    {
      userId,
      companyId,
      departmentId,
      action: "write",
    },
  );
});

test("assertPropagationActor rejects without permission", async () => {
  await assert.rejects(
    () =>
      assertPropagationActor(makeTx(), {
        userId,
        companyId,
        departmentId,
        action: "read",
      }),
    (error) => error.code === "COMPETENCY_PROPAGATION_FORBIDDEN",
  );
});