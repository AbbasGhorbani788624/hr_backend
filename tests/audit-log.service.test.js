import assert from "node:assert/strict";
import { test } from "node:test";
import { describeAuditEvent } from "../src/modules/audit-log/audit-log.descriptions.js";
import { listOrganizationAuditLogs } from "../src/modules/audit-log/audit-log.service.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";

const companyId = "11111111-1111-4111-8111-111111111111";

test("describeAuditEvent returns human-readable label", () => {
  assert.match(
    describeAuditEvent("EMPLOYEE_POSITION_ASSIGNMENT_ENDED"),
    /پایان/,
  );
});

test("listOrganizationAuditLogs enforces tenant and permission", async () => {
  let queriedCompanyId = null;
  const prisma = {
    userCompanyRole: {
      findFirst: async () => null,
    },
    rolePermission: {
      findFirst: async ({ where }) =>
        where.permission?.code === PERMISSIONS.ORGANIZATION_AUDIT_READ
          ? { id: "grant" }
          : null,
    },
    auditLog: {
      findMany: async ({ where }) => {
        queriedCompanyId = where.companyId;
        return [];
      },
    },
  };

  await listOrganizationAuditLogs(prisma, {
    userId: "user-1",
    companyId,
    entityType: "EMPLOYEE_POSITION_ASSIGNMENT",
  });

  assert.equal(queriedCompanyId, companyId);
});

test("listOrganizationAuditLogs denies without permission", async () => {
  const prisma = {
    userCompanyRole: { findFirst: async () => null },
    rolePermission: { findFirst: async () => null },
  };

  await assert.rejects(
    () =>
      listOrganizationAuditLogs(prisma, {
        userId: "user-1",
        companyId,
      }),
    (error) => error.code === "FORBIDDEN",
  );
});