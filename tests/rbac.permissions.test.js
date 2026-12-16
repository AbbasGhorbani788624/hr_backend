import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GLOBAL_SYSTEM_ROLE_CODES,
  PERMISSIONS,
  isAssignablePermission,
} from "../src/modules/rbac/permissions.catalog.js";
import {
  userHasPermission,
  validateCustomRolePermissionCodes,
} from "../src/modules/rbac/rbac.service.js";

test("HR_MANAGER is not a global system role code", () => {
  assert.equal(GLOBAL_SYSTEM_ROLE_CODES.includes("HR_MANAGER"), false);
  assert.equal(GLOBAL_SYSTEM_ROLE_CODES.includes("COMPANY_ADMIN"), true);
});

test("validateCustomRolePermissionCodes rejects unknown permission", () => {
  assert.throws(
    () => validateCustomRolePermissionCodes(["system.secret.power"]),
    (error) => error.code === "PERMISSION_NOT_ASSIGNABLE",
  );
});

test("validateCustomRolePermissionCodes rejects system-only catalog permission", () => {
  assert.throws(
    () => validateCustomRolePermissionCodes([PERMISSIONS.RBAC_ROLES_MANAGE]),
    (error) => error.code === "PERMISSION_NOT_ASSIGNABLE",
  );
});

test("userHasPermission grants COMPANY_ADMIN all assignable permissions", async () => {
  const tx = {
    userCompanyRole: {
      findFirst: async ({ where }) => {
        if (where.role?.is?.code === "SUPER_ADMIN") {
          return null;
        }
        if (where.role?.is?.code === "COMPANY_ADMIN") {
          return { id: "admin" };
        }
        return null;
      },
    },
    rolePermission: { findFirst: async () => null },
  };

  const allowed = await userHasPermission(
    tx,
    "u1",
    "c1",
    PERMISSIONS.DEPARTMENTS_WRITE,
  );
  assert.equal(allowed, true);
});

test("userHasPermission uses role permissions for custom roles", async () => {
  const tx = {
    userCompanyRole: {
      findFirst: async ({ where }) => {
        if (where.role?.is?.code === "COMPANY_ADMIN") {
          return null;
        }
        return null;
      },
    },
    rolePermission: {
      findFirst: async ({ where }) =>
        where.permission.code === PERMISSIONS.GOALS_DEFINITIONS_WRITE
          ? { id: "g1" }
          : null,
    },
  };

  assert.equal(
    await userHasPermission(tx, "hr", "c1", PERMISSIONS.GOALS_DEFINITIONS_WRITE),
    true,
  );
  assert.equal(
    await userHasPermission(tx, "hr", "c1", PERMISSIONS.DEPARTMENTS_WRITE),
    false,
  );
});

test("tenant-facing permissions are assignable; rbac.roles.manage is not", () => {
  assert.equal(isAssignablePermission(PERMISSIONS.DEPARTMENTS_READ), true);
  assert.equal(isAssignablePermission(PERMISSIONS.RBAC_ROLES_MANAGE), false);
});

test("evaluation permissions are not assignable to custom roles", () => {
  assert.equal(isAssignablePermission(PERMISSIONS.EVALUATION_CYCLES_WRITE), false);
  assert.equal(isAssignablePermission(PERMISSIONS.EVALUATION_PARTICIPATION_READ), false);
});