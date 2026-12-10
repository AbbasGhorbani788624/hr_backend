import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyEmployeeJobChange,
  assertActiveCareerPathBetweenJobs,
  findActiveJobAssignmentWithDifferentJob,
} from "../src/modules/employee-assignments/job-change.service.js";
import {
  changeAdminJobAssignment,
  createAdminJobAssignment,
} from "../src/modules/employee-assignments/admin-job-assignment.service.js";
import { updateJobCareerPath } from "../src/modules/jobs/job-career-path.service.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const employeeId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const jobA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const jobB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const jobC = "cccccccc-cccc-4ccc-8ccc-cccccccccc01";
const assignmentId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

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

const activeAssignment = (jobId = jobA) => ({
  id: assignmentId,
  companyId,
  employeeId,
  jobId,
  status: "ACTIVE",
  startDate: new Date("2025-01-01T00:00:00.000Z"),
  endDate: null,
  isPrimary: true,
});

test("initial admin job assignment succeeds without career path", async () => {
  let created = false;
  const prisma = {
    ...makeAuthPrisma({ permissions: [PERMISSIONS.EMPLOYEES_WRITE] }),
    $transaction: async (cb) => {
      const tx = {
        employee: { findFirst: async () => ({ id: employeeId }) },
        $queryRaw: async () => [],
        employeeJobAssignment: {
          findFirst: async () => null,
          create: async () => {
            created = true;
            return {
              id: "new-assignment",
              companyId,
              employeeId,
              jobId: jobA,
              isPrimary: true,
              proficiencyLevel: null,
              startDate: new Date("2025-01-01"),
              endDate: null,
              status: "ACTIVE",
              description: null,
              job: { id: jobA, title: "A", code: "A" },
            };
          },
          updateMany: async () => ({ count: 0 }),
        },
        job: { findFirst: async () => ({ id: jobA }) },
        auditLog: { create: async () => {} },
      };
      return cb(tx);
    },
  };

  await createAdminJobAssignment(prisma, {
    userId,
    companyId,
    employeeId,
    input: {
      jobId: jobA,
      startDate: "2025-01-01",
      status: "ACTIVE",
      isPrimary: true,
    },
  });

  assert.equal(created, true);
});

test("applyEmployeeJobChange accepts any active path type between jobs", async () => {
  const tx = {
    employeeJobAssignment: {
      findFirst: async () => activeAssignment(),
      update: async () => {},
      updateMany: async () => ({ count: 0 }),
      create: async () => ({ id: "new-id" }),
    },
    job: { findFirst: async () => ({ id: jobB }) },
    jobCareerPath: {
      findFirst: async () => ({ id: "transition-path" }),
    },
  };

  await applyEmployeeJobChange(tx, {
    companyId,
    employeeId,
    assignmentId,
    newJobId: jobB,
    effectiveDate: "2025-06-01",
  });
});

test("applyEmployeeJobChange succeeds when active career path exists", async () => {
  let updateRan = false;
  let createRan = false;
  const assignments = [activeAssignment()];

  const tx = {
    employeeJobAssignment: {
      findFirst: async ({ where }) =>
        where.id === assignmentId ? { ...assignments[0] } : null,
      update: async ({ data }) => {
        updateRan = true;
        Object.assign(assignments[0], data);
      },
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }) => {
        createRan = true;
        return { id: "new-id" };
      },
    },
    job: {
      findFirst: async () => ({ id: jobB }),
    },
    jobCareerPath: {
      findFirst: async () => ({ id: "path-vertical" }),
    },
  };

  const result = await applyEmployeeJobChange(tx, {
    companyId,
    employeeId,
    assignmentId,
    newJobId: jobB,
    effectiveDate: "2025-06-01",
    isPrimary: true,
  });

  assert.equal(updateRan, true);
  assert.equal(createRan, true);
  assert.equal(result.previousAssignmentId, assignmentId);
  assert.equal(result.newAssignmentId, "new-id");
});

test("applyEmployeeJobChange rejects missing active career path", async () => {
  const tx = {
    employeeJobAssignment: {
      findFirst: async () => activeAssignment(),
    },
    job: {
      findFirst: async () => ({ id: jobB }),
    },
    jobCareerPath: {
      findFirst: async () => null,
    },
  };

  await assert.rejects(
    () =>
      applyEmployeeJobChange(tx, {
        companyId,
        employeeId,
        assignmentId,
        newJobId: jobB,
        effectiveDate: "2025-06-01",
      }),
    (error) => error.code === "JOB_CHANGE_CAREER_PATH_REQUIRED",
  );
});

test("inactive career path is not accepted for job change", async () => {
  const tx = {
    employeeJobAssignment: {
      findFirst: async () => activeAssignment(),
    },
    job: {
      findFirst: async () => ({ id: jobB }),
    },
    jobCareerPath: {
      findFirst: async ({ where }) =>
        where.status === "ACTIVE" ? null : { id: "inactive" },
    },
  };

  await assert.rejects(
    () =>
      assertActiveCareerPathBetweenJobs(tx, companyId, jobA, jobB),
    (error) => error.code === "JOB_CHANGE_CAREER_PATH_REQUIRED",
  );
});

test("job change rejects inactive destination job", async () => {
  const tx = {
    employeeJobAssignment: {
      findFirst: async () => activeAssignment(),
    },
    job: {
      findFirst: async () => null,
    },
    jobCareerPath: {
      findFirst: async () => ({ id: "path" }),
    },
  };

  await assert.rejects(
    () =>
      applyEmployeeJobChange(tx, {
        companyId,
        employeeId,
        assignmentId,
        newJobId: jobB,
        effectiveDate: "2025-06-01",
      }),
    (error) => error.code === "INVALID_JOB",
  );
});

test("career path assertion uses same company scope", async () => {
  let companyFilter = null;
  const tx = {
    jobCareerPath: {
      findFirst: async ({ where }) => {
        companyFilter = where.companyId;
        return null;
      },
    },
  };

  await assert.rejects(
    () => assertActiveCareerPathBetweenJobs(tx, companyId, jobA, jobB),
    (error) => error.code === "JOB_CHANGE_CAREER_PATH_REQUIRED",
  );
  assert.equal(companyFilter, companyId);
});

test("applyEmployeeJobChange preserves previous assignment history in place", async () => {
  const stored = activeAssignment();
  const tx = {
    employeeJobAssignment: {
      findFirst: async () => stored,
      update: async ({ data }) => {
        Object.assign(stored, data);
      },
      updateMany: async () => ({ count: 0 }),
      create: async () => ({ id: "next-assignment" }),
    },
    job: { findFirst: async () => ({ id: jobB }) },
    jobCareerPath: { findFirst: async () => ({ id: "p" }) },
  };

  await applyEmployeeJobChange(tx, {
    companyId,
    employeeId,
    assignmentId,
    newJobId: jobB,
    effectiveDate: "2025-06-01",
  });

  assert.equal(stored.status, "INACTIVE");
  assert.equal(stored.id, assignmentId);
  assert.equal(formatIso(stored.endDate), "2025-05-31");
});

test("createAdminJobAssignment rejects when another active job exists", async () => {
  const prisma = {
    ...makeAuthPrisma({ permissions: [PERMISSIONS.EMPLOYEES_WRITE] }),
    $transaction: async (cb) => {
      const tx = {
        employee: {
          findFirst: async () => ({ id: employeeId }),
        },
        $queryRaw: async () => [],
        employeeJobAssignment: {
          findFirst: async () => ({ id: "other", jobId: jobA }),
        },
        job: { findFirst: async () => ({ id: jobB }) },
      };
      return cb(tx);
    },
  };

  await assert.rejects(
    () =>
      createAdminJobAssignment(prisma, {
        userId,
        companyId,
        employeeId,
        input: {
          jobId: jobB,
          startDate: "2025-06-01",
          status: "ACTIVE",
        },
      }),
    (error) => error.code === "JOB_ASSIGNMENT_USE_CHANGE_ENDPOINT",
  );
});

test("changeAdminJobAssignment rejects without career path", async () => {
  const prisma = {
    ...makeAuthPrisma({ permissions: [PERMISSIONS.EMPLOYEES_WRITE] }),
    $transaction: async (cb) => {
      const tx = {
        employee: { findFirst: async () => ({ id: employeeId }) },
        $queryRaw: async () => [],
        employeeJobAssignment: {
          findFirst: async () => activeAssignment(),
          update: async () => {
            throw new Error("should not update");
          },
          create: async () => {
            throw new Error("should not create");
          },
        },
        job: { findFirst: async () => ({ id: jobB }) },
        jobCareerPath: { findFirst: async () => null },
        auditLog: { create: async () => {} },
      };
      return cb(tx);
    },
  };

  await assert.rejects(
    () =>
      changeAdminJobAssignment(prisma, {
        userId,
        companyId,
        employeeId,
        assignmentId,
        input: {
          newJobId: jobB,
          effectiveDate: "2025-06-01",
        },
      }),
    (error) => error.code === "JOB_CHANGE_CAREER_PATH_REQUIRED",
  );
});

test("changeAdminJobAssignment succeeds with active career path", async () => {
  const createdId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const previous = activeAssignment();

  const prisma = {
    ...makeAuthPrisma({ permissions: [PERMISSIONS.EMPLOYEES_WRITE] }),
    $transaction: async (cb) => {
      const tx = {
        employee: { findFirst: async () => ({ id: employeeId }) },
        $queryRaw: async () => [],
        employeeJobAssignment: {
          findFirst: async ({ where }) => {
            if (where.id === assignmentId && previous.status === "ACTIVE") {
              return { ...previous };
            }
            if (where.id === assignmentId) {
              return {
                ...previous,
                status: "INACTIVE",
                endDate: new Date("2025-05-31"),
                job: { id: jobA, title: "A", code: "A" },
              };
            }
            if (where.id === createdId) {
              return {
                id: createdId,
                companyId,
                employeeId,
                jobId: jobB,
                isPrimary: true,
                proficiencyLevel: null,
                startDate: new Date("2025-06-01"),
                endDate: null,
                status: "ACTIVE",
                description: null,
                job: { id: jobB, title: "B", code: "B" },
              };
            }
            return null;
          },
          update: async ({ data }) => Object.assign(previous, data),
          updateMany: async () => ({ count: 0 }),
          create: async () => ({ id: createdId }),
        },
        job: { findFirst: async () => ({ id: jobB }) },
        jobCareerPath: { findFirst: async () => ({ id: "path" }) },
        auditLog: { create: async () => {} },
      };
      return cb(tx);
    },
  };

  const result = await changeAdminJobAssignment(prisma, {
    userId,
    companyId,
    employeeId,
    assignmentId,
    input: {
      newJobId: jobB,
      effectiveDate: "2025-06-01",
      isPrimary: true,
    },
  });
  assert.equal(result.assignment.jobId, jobB);
  assert.equal(result.previousAssignment.status, "INACTIVE");
});

test("position assignments are not touched during job change domain logic", async () => {
  const tx = {
    employeeJobAssignment: {
      findFirst: async () => activeAssignment(),
      update: async () => {},
      updateMany: async () => ({ count: 0 }),
      create: async () => ({ id: "new" }),
    },
    employeePositionAssignment: {
      update: async () => {
        throw new Error("position must not change");
      },
    },
    job: { findFirst: async () => ({ id: jobB }) },
    jobCareerPath: { findFirst: async () => ({ id: "path" }) },
  };

  await applyEmployeeJobChange(tx, {
    companyId,
    employeeId,
    assignmentId,
    newJobId: jobB,
    effectiveDate: "2025-06-01",
  });
});

test("reactivating career path that creates cycle is rejected", async () => {
  const pathId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  const prisma = {
    jobCareerPath: {
      findFirst: async () => ({
        id: pathId,
        fromJobId: jobA,
        toJobId: jobB,
        status: "INACTIVE",
      }),
      findMany: async () => [
        { fromJobId: jobB, toJobId: jobC },
        { fromJobId: jobC, toJobId: jobA },
      ],
      update: async () => {
        throw new Error("should not update");
      },
    },
    job: {
      findFirst: async ({ where }) =>
        [jobA, jobB].includes(where.id)
          ? { id: where.id, status: "ACTIVE", title: "Job" }
          : null,
    },
  };

  await assert.rejects(
    () => updateJobCareerPath(prisma, companyId, pathId, { status: "ACTIVE" }),
    (error) => error.code === "JOB_CAREER_PATH_CYCLE",
  );
});

test("failed career path check does not mutate assignments", async () => {
  const stored = activeAssignment();
  const tx = {
    employeeJobAssignment: {
      findFirst: async () => stored,
      update: async () => {
        throw new Error("update should not run");
      },
      create: async () => {
        throw new Error("create should not run");
      },
    },
    job: { findFirst: async () => ({ id: jobB }) },
    jobCareerPath: { findFirst: async () => null },
  };

  await assert.rejects(
    () =>
      applyEmployeeJobChange(tx, {
        companyId,
        employeeId,
        assignmentId,
        newJobId: jobB,
        effectiveDate: "2025-06-01",
      }),
    (error) => error.code === "JOB_CHANGE_CAREER_PATH_REQUIRED",
  );
  assert.equal(stored.status, "ACTIVE");
  assert.equal(stored.endDate, null);
});

test("findActiveJobAssignmentWithDifferentJob finds conflicting active stint", async () => {
  const tx = {
    employeeJobAssignment: {
      findFirst: async ({ where }) => {
        assert.equal(where.jobId.not, jobB);
        return { id: assignmentId, jobId: jobA };
      },
    },
  };

  const row = await findActiveJobAssignmentWithDifferentJob(
    tx,
    companyId,
    employeeId,
    jobB,
  );
  assert.equal(row.jobId, jobA);
});

function formatIso(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}