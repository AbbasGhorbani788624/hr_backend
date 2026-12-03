import assert from "node:assert/strict";
import { test } from "node:test";
import {
  endAdminPositionAssignment,
  patchAdminPositionAssignment,
} from "../src/modules/employee-assignments/admin-position-assignment.service.js";
import {
  endAdminJobAssignment,
  patchAdminJobAssignment,
} from "../src/modules/employee-assignments/admin-job-assignment.service.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const otherCompanyId = "22222222-2222-4222-8222-222222222222";
const employeeId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const assignmentId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const makeAuthPrisma = ({ admin = false, permissions = [] } = {}) => {
  const grant = new Set(permissions);
  return {
    userCompanyRole: {
      findFirst: async ({ where }) => {
        if (where.role?.is?.code === "COMPANY_ADMIN") {
          return admin ? { id: "admin" } : null;
        }
        return null;
      },
    },
    rolePermission: {
      findFirst: async ({ where }) =>
        grant.has(where.permission?.code) ? { id: "perm" } : null,
    },
  };
};

test("patchAdminPositionAssignment demotes overlapping primaries", async () => {
  const updates = [];
  const current = {
    id: assignmentId,
    companyId,
    employeeId,
    positionId: "pos-1",
    workDepartmentId: null,
    assignmentType: "PRIMARY",
    isPrimary: false,
    startDate: new Date("2024-01-01"),
    endDate: null,
    allocationPercentage: null,
    status: "ACTIVE",
    deletedAt: null,
  };

  const tx = {
    employee: { findFirst: async () => ({ id: employeeId }) },
    $queryRaw: async () => [{ id: employeeId }],
    employeePositionAssignment: {
      findFirst: async () => current,
      updateMany: async (args) => {
        updates.push(args);
        return { count: 1 };
      },
      update: async ({ data }) => ({ ...current, ...data }),
    },
    auditLog: { create: async ({ data }) => data },
  };

  const prisma = {
    ...makeAuthPrisma({ permissions: [PERMISSIONS.POSITION_ASSIGNMENTS_WRITE] }),
    $transaction: async (fn) => fn(tx),
  };

  await patchAdminPositionAssignment(prisma, {
    userId,
    companyId,
    employeeId,
    assignmentId,
    input: { isPrimary: true },
  });

  assert.equal(updates.length, 1);
  assert.equal(updates[0].data.isPrimary, false);
});

test("patchAdminPositionAssignment rejects wrong employee ownership", async () => {
  const tx = {
    employee: { findFirst: async () => ({ id: employeeId }) },
    $queryRaw: async () => [{ id: employeeId }],
    employeePositionAssignment: {
      findFirst: async () => null,
    },
  };

  const prisma = {
    ...makeAuthPrisma({ admin: true }),
    $transaction: async (fn) => fn(tx),
  };

  await assert.rejects(
    () =>
      patchAdminPositionAssignment(prisma, {
        userId,
        companyId,
        employeeId,
        assignmentId,
        input: { isPrimary: false },
      }),
    (error) => error.code === "POSITION_ASSIGNMENT_NOT_FOUND",
  );
});

test("endAdminPositionAssignment sets ENDED and audit", async () => {
  const audits = [];
  const current = {
    id: assignmentId,
    companyId,
    employeeId,
    positionId: "pos-1",
    isPrimary: true,
    startDate: new Date("2024-01-01"),
    endDate: null,
    status: "ACTIVE",
    deletedAt: null,
    assignmentType: "PRIMARY",
    workDepartmentId: null,
    allocationPercentage: null,
  };

  const tx = {
    employee: { findFirst: async () => ({ id: employeeId }) },
    $queryRaw: async () => [{ id: employeeId }],
    employeePositionAssignment: {
      findFirst: async () => current,
      update: async ({ data }) => {
        assert.equal(data.status, "ENDED");
        assert.equal(data.isPrimary, false);
        return { ...current, ...data };
      },
    },
    auditLog: {
      create: async ({ data }) => {
        audits.push(data);
        return data;
      },
    },
  };

  const prisma = {
    ...makeAuthPrisma({ admin: true }),
    $transaction: async (fn) => fn(tx),
  };

  await endAdminPositionAssignment(prisma, {
    userId,
    companyId,
    employeeId,
    assignmentId,
    input: { endDate: "2024-06-30" },
  });

  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, "EMPLOYEE_POSITION_ASSIGNMENT_ENDED");
});

test("endAdminPositionAssignment rejects invalid end date", async () => {
  const current = {
    id: assignmentId,
    companyId,
    employeeId,
    startDate: new Date("2024-06-01"),
    status: "ACTIVE",
    deletedAt: null,
    isPrimary: false,
  };

  const tx = {
    employee: { findFirst: async () => ({ id: employeeId }) },
    $queryRaw: async () => [{ id: employeeId }],
    employeePositionAssignment: { findFirst: async () => current },
  };

  const prisma = {
    ...makeAuthPrisma({ permissions: [PERMISSIONS.POSITION_ASSIGNMENTS_WRITE] }),
    $transaction: async (fn) => fn(tx),
  };

  await assert.rejects(
    () =>
      endAdminPositionAssignment(prisma, {
        userId,
        companyId,
        employeeId,
        assignmentId,
        input: { endDate: "2024-01-01" },
      }),
    (error) => error.code === "INVALID_POSITION_ASSIGNMENT_DATES",
  );
});

test("patchAdminPositionAssignment forbidden without write permission", async () => {
  const prisma = makeAuthPrisma();
  await assert.rejects(
    () =>
      patchAdminPositionAssignment(prisma, {
        userId,
        companyId: otherCompanyId,
        employeeId,
        assignmentId,
        input: { isPrimary: false },
      }),
    (error) => error.code === "FORBIDDEN",
  );
});

test("endAdminJobAssignment sets INACTIVE and clears primary", async () => {
  const audits = [];
  const current = {
    id: assignmentId,
    companyId,
    employeeId,
    jobId: "job-1",
    isPrimary: true,
    startDate: new Date("2024-01-01"),
    endDate: null,
    status: "ACTIVE",
    proficiencyLevel: null,
    description: null,
  };

  const tx = {
    employee: { findFirst: async () => ({ id: employeeId }) },
    $queryRaw: async () => [{ id: employeeId }],
    employeeJobAssignment: {
      findFirst: async () => current,
      update: async ({ data }) => {
        assert.equal(data.status, "INACTIVE");
        assert.equal(data.isPrimary, false);
        return { ...current, ...data, job: { id: "job-1" } };
      },
    },
    auditLog: {
      create: async ({ data }) => {
        audits.push(data);
        return data;
      },
    },
  };

  const prisma = {
    ...makeAuthPrisma({ permissions: [PERMISSIONS.EMPLOYEES_WRITE] }),
    $transaction: async (fn) => fn(tx),
  };

  await endAdminJobAssignment(prisma, {
    userId,
    companyId,
    employeeId,
    assignmentId,
    input: {},
  });

  assert.equal(audits[0].action, "EMPLOYEE_JOB_ASSIGNMENT_ENDED");
});

test("patchAdminJobAssignment blocks inactive record edits", async () => {
  const current = {
    id: assignmentId,
    companyId,
    employeeId,
    jobId: "job-1",
    isPrimary: false,
    startDate: new Date("2023-01-01"),
    endDate: new Date("2023-12-31"),
    status: "INACTIVE",
    proficiencyLevel: null,
    description: null,
  };

  const tx = {
    employee: { findFirst: async () => ({ id: employeeId }) },
    $queryRaw: async () => [{ id: employeeId }],
    employeeJobAssignment: { findFirst: async () => current },
  };

  const prisma = {
    ...makeAuthPrisma({ admin: true }),
    $transaction: async (fn) => fn(tx),
  };

  await assert.rejects(
    () =>
      patchAdminJobAssignment(prisma, {
        userId,
        companyId,
        employeeId,
        assignmentId,
        input: { description: "x" },
      }),
    (error) => error.code === "INACTIVE_JOB_ASSIGNMENT_IMMUTABLE",
  );
});