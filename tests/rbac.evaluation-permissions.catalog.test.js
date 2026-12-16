import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EVALUATION_PERMISSION_CODES,
  PERMISSIONS,
  isAssignablePermission,
  isAssignableToCustomRoles,
  isEvaluationPermission,
} from "../src/modules/rbac/permissions.catalog.js";
import { validateCustomRolePermissionCodes } from "../src/modules/rbac/rbac.service.js";
import {
  listAssignablePermissions,
  listPermissionCatalog,
} from "../src/modules/rbac/role.service.js";

test("all evaluation permissions are system-managed and not assignable to custom roles", () => {
  assert.equal(EVALUATION_PERMISSION_CODES.length, 8);
  for (const code of EVALUATION_PERMISSION_CODES) {
    assert.equal(isEvaluationPermission(code), true);
    assert.equal(isAssignablePermission(code), false);
    assert.equal(isAssignableToCustomRoles(code), false);
  }
});

test("listAssignablePermissions excludes evaluation permissions", () => {
  const assignable = listAssignablePermissions();
  const codes = new Set(assignable.map((item) => item.code));
  for (const code of EVALUATION_PERMISSION_CODES) {
    assert.equal(codes.has(code), false);
  }
  for (const item of assignable) {
    assert.equal(item.assignableToCustomRoles, true);
  }
});

test("listPermissionCatalog includes evaluation entries flagged systemManaged", () => {
  const catalog = listPermissionCatalog();
  const evaluationEntries = catalog.filter((item) => item.module === "evaluation");
  assert.equal(evaluationEntries.length, 8);
  for (const item of evaluationEntries) {
    assert.equal(item.assignableToCustomRoles, false);
    assert.equal(item.systemManaged, true);
  }
});

test("validateCustomRolePermissionCodes rejects administrative evaluation permission", () => {
  assert.throws(
    () => validateCustomRolePermissionCodes([PERMISSIONS.EVALUATION_CYCLES_WRITE]),
    (error) => error.code === "PERMISSION_NOT_ASSIGNABLE",
  );
});

test("validateCustomRolePermissionCodes rejects mixed valid and evaluation permissions", () => {
  assert.throws(
    () =>
      validateCustomRolePermissionCodes([
        PERMISSIONS.DEPARTMENTS_READ,
        PERMISSIONS.EVALUATION_ASSIGNMENTS_READ,
      ]),
    (error) => error.code === "PERMISSION_NOT_ASSIGNABLE",
  );
});

test("validateCustomRolePermissionCodes allows non-evaluation operational permissions", () => {
  assert.doesNotThrow(() =>
    validateCustomRolePermissionCodes([
      PERMISSIONS.DEPARTMENTS_READ,
      PERMISSIONS.EMPLOYEES_READ,
    ]),
  );
});