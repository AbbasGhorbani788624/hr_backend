import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createPositionJobRequirement,
  listPositionJobRequirements,
} from "../src/modules/position-job-requirements/position-job-requirement.service.js";
import { createAdminPositionAssignment } from "../src/modules/employee-assignments/admin-position-assignment.service.js";
import { createAdminJobAssignment } from "../src/modules/employee-assignments/admin-job-assignment.service.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const positionId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const jobId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const employeeId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const linkId = "10101010-1010-4010-8010-101010101010";

const makeAuthPrisma = ({ admin = true, permission = null } = {}) => ({
  userCompanyRole: {
    findFirst: async () => (admin ? { id: "role" } : null),
  },
  rolePermission: {
    findFirst: async ({ where } = {}) => {
      if (admin) return { id: "rp" };
      if (permission && where?.permission?.code === permission) return { id: "rp" };
      return null;
    },
  },
});

test("createPositionJobRequirement demotes other primary links on same position", async () => {
  const updates = [];
  const prisma = {
    ...makeAuthPrisma({ admin: true }),
    position: {
      findFirst: async () => ({ id: positionId }),
    },
    job: {
      findFirst: async () => ({ id: jobId }),
    },
    positionJobRequirement: {
      findMany: async ({ where }) => {
        if (where.isPrimary) {
          return [
            {
              id: "old-primary",
              validFrom: new Date("2000-01-01"),
              validTo: null,
            },
          ];
        }
        return [];
      },
      update: async (args) => {
        updates.push(args);
        return args;
      },
      create: async ({ data }) => ({
        id: linkId,
        ...data,
        validFrom: data.validFrom ?? new Date(),
        validTo: data.validTo ?? null,
        position: { id: positionId, title: "P", positionCode: "POS" },
        job: { id: jobId, title: "J", jobCode: "JOB" },
      }),
    },
    auditLog: { create: async () => ({}) },
  };

  await createPositionJobRequirement(prisma, {
    userId,
    companyId,
    positionId,
    jobId,
    data: { isPrimary: true, validFrom: "2020-01-01" },
  });

  assert.equal(updates.length, 1);
  assert.equal(updates[0].data.isPrimary, false);
  assert.equal(updates[0].where.id, "old-primary");
});

test("createAdminPositionAssignment writes audit log", async () => {
  const audits = [];
  const creates = [];

  const tx = {
    employee: {
      findFirst: async () => ({ id: employeeId }),
    },
    $queryRaw: async () => [{ id: employeeId }],
    employeePositionAssignment: {
      updateMany: async () => ({ count: 0 }),
      create: async ({ data, select }) => {
        const row = { id: "asg-1", ...data };
        creates.push(row);
        return row;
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
    position: {
      findFirst: async () => ({ id: positionId }),
    },
  };

  tx.$queryRaw = async (strings, ...values) => {
    const sql = String(strings[0] ?? "");
    if (sql.includes("positions")) {
      return [{ id: positionId }];
    }
    return [{ id: employeeId }];
  };

  await createAdminPositionAssignment(prisma, {
    userId,
    companyId,
    employeeId,
    input: {
      positionId,
      startDate: "2024-01-01",
      isPrimary: true,
    },
  });

  assert.equal(creates.length, 1);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, "EMPLOYEE_POSITION_ASSIGNMENT_CREATED");
});

test("listPositionJobRequirements filters by tenant companyId", async () => {
  const findManyArgs = [];
  const prisma = {
    ...makeAuthPrisma({ admin: true }),
    positionJobRequirement: {
      findMany: async (args) => {
        findManyArgs.push(args);
        return [];
      },
    },
  };

  await listPositionJobRequirements(prisma, {
    userId,
    companyId,
    positionId,
    jobId: null,
  });

  assert.equal(findManyArgs[0].where.companyId, companyId);
  assert.equal(findManyArgs[0].where.positionId, positionId);
});

test("createAdminJobAssignment rejects invalid proficiency", async () => {
  const prisma = makeAuthPrisma({ admin: true });
  await assert.rejects(
    () =>
      createAdminJobAssignment(prisma, {
        userId,
        companyId,
        employeeId,
        input: {
          jobId,
          startDate: "2024-01-01",
          proficiencyLevel: "NOPE",
        },
      }),
    (error) => error.code === "INVALID_PROFICIENCY_LEVEL",
  );
});