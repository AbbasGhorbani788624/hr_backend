import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import Fastify from "fastify";
import { calculateJobExperienceYears } from "../src/modules/person-profile/person-job-profile.service.js";
import personJobProfileRoutes from "../src/modules/person-profile/person-job-profile.routes.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const employeeId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const jobId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

let app;

const rbacAllowAll = {
  userCompanyRole: {
    findFirst: async () => ({ id: "role-1" }),
  },
  rolePermission: {
    findFirst: async () => ({ id: "perm-1" }),
  },
};

const mountApp = async (prisma) => {
  app = Fastify();
  app.decorate("authenticate", async (request, reply) => {
    const headerUser = request.headers["x-user"];
    if (!headerUser) {
      return reply.code(401).send({
        success: false,
        message: "احراز هویت انجام نشد",
        code: "UNAUTHORIZED",
      });
    }

    request.auth = { userId: headerUser };
  });
  app.decorate("prisma", { ...rbacAllowAll, ...prisma });
  await app.register(personJobProfileRoutes, {
    prefix: "/api/me/profile/person",
  });
  await app.ready();
};

const createApp = async (assignments = []) => {
  await mountApp({
    employee: {
      findFirst: async ({ where }) =>
        where.person?.user?.id === userId
          ? {
              id: employeeId,
              companyId,
              personId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            }
          : null,
    },
    job: {
      findMany: async () => [],
    },
    employeeJobAssignment: {
      findMany: async () => assignments,
    },
  });
};

afterEach(async () => {
  if (app) await app.close();
  app = null;
});

test("job experience counts inclusive days and merges overlapping assignment ranges", () => {
  const assignments = [
    {
      status: "INACTIVE",
      startDate: new Date("2025-01-01T00:00:00.000Z"),
      endDate: new Date("2025-01-10T00:00:00.000Z"),
    },
    {
      status: "INACTIVE",
      startDate: new Date("2025-01-06T00:00:00.000Z"),
      endDate: new Date("2025-01-20T00:00:00.000Z"),
    },
  ];

  assert.equal(
    calculateJobExperienceYears(
      assignments,
      new Date("2025-12-31T00:00:00.000Z"),
    ),
    0.05,
  );
  assert.equal(
    calculateJobExperienceYears(
      [
        {
          status: "ACTIVE",
          startDate: new Date("2026-01-11T00:00:00.000Z"),
          endDate: null,
        },
      ],
      new Date("2026-01-10T00:00:00.000Z"),
    ),
    0,
  );
  assert.throws(
    () =>
      calculateJobExperienceYears(
        [
          {
            status: "INACTIVE",
            startDate: new Date("2025-01-01T00:00:00.000Z"),
            endDate: null,
          },
        ],
        new Date("2025-12-31T00:00:00.000Z"),
      ),
    { code: "JOB_ASSIGNMENT_END_DATE_REQUIRED" },
  );
});

test("job profile GET returns per-assignment and combined computed experience", async () => {
  const assignment = (id, startDate, endDate) => ({
    id,
    jobId,
    isPrimary: false,
    startDate: new Date(`${startDate}T00:00:00.000Z`),
    endDate: new Date(`${endDate}T00:00:00.000Z`),
    status: "INACTIVE",
    description: null,
    job: {
      id: jobId,
      code: "JOB-1",
      title: "کارشناس",
      description: null,
      purpose: null,
      employmentCategory: null,
      status: "ACTIVE",
      competencies: [],
    },
    profileSections: [],
  });

  await createApp([
    assignment("assignment-1", "2025-01-01", "2025-01-10"),
    assignment("assignment-2", "2025-01-06", "2025-01-20"),
  ]);

  const response = await app.inject({
    method: "GET",
    url: "/api/me/profile/person/jobs",
    headers: { "x-user": userId },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.assignments[0].experienceYears, 0.03);
  assert.equal(response.json().data.assignments[1].experienceYears, 0.04);
  assert.equal(response.json().data.assignments[0].totalExperienceYears, 0.05);
  assert.equal(response.json().data.assignments[1].totalExperienceYears, 0.05);
});

test("job assignment POST creates a dated assignment and returns computed experience", async () => {
  const assignments = [];
  const availableJob = {
    id: jobId,
    code: "JOB-1",
    title: "کارشناس",
    description: null,
    purpose: null,
    employmentCategory: null,
    status: "ACTIVE",
    competencies: [],
  };
  const tx = {
    employee: {
      findFirst: async () => ({
        id: employeeId,
        companyId,
        personId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      }),
    },
    job: {
      findFirst: async () => ({ id: jobId }),
    },
    employeeJobAssignment: {
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }) => {
        const assignment = {
          id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
          ...data,
          job: availableJob,
          profileSections: [],
        };
        assignments.push(assignment);
        return { id: assignment.id };
      },
      findMany: async () => assignments,
    },
    $queryRaw: async () => [],
  };

  await mountApp({
    ...tx,
    employee: tx.employee,
    job: {
      ...tx.job,
      findMany: async () => [availableJob],
    },
    employeeJobAssignment: tx.employeeJobAssignment,
    $transaction: async (callback) => callback(tx),
  });

  const response = await app.inject({
    method: "POST",
    url: "/api/me/profile/person/jobs",
    headers: { "x-user": userId },
    payload: {
      jobId,
      isPrimary: true,
      startDate: "2025-01-01",
      description: "سابقه نمونه",
    },
  });

  assert.equal(response.statusCode, 201);
  assert.equal(response.json().data.jobId, jobId);
  assert.equal(response.json().data.isPrimary, true);
  assert.equal(response.json().data.experienceYears > 0, true);
  assert.equal("proficiencyLevel" in response.json().data, false);
  assert.equal("experienceYears" in assignments[0], false);
});

test("job profile PATCH replaces performance data on its own assignment section", async () => {
  const assignmentId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  const job = {
    id: jobId,
    code: "JOB-1",
    title: "کارشناس",
    description: null,
    purpose: null,
    employmentCategory: null,
    status: "ACTIVE",
    competencies: [],
  };
  const assignment = {
    id: assignmentId,
    jobId,
    isPrimary: false,
    startDate: new Date("2025-01-01T00:00:00.000Z"),
    endDate: null,
    status: "ACTIVE",
    description: null,
    job,
  };
  const sections = [];
  let performances = [];
  const tx = {
    employee: {
      findFirst: async () => ({
        id: employeeId,
        companyId,
        personId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      }),
    },
    employeeJobAssignment: {
      findFirst: async () => ({
        id: assignmentId,
        jobId,
      }),
    },
    employeeProfile: {
      upsert: async () => ({
        id: "99999999-9999-4999-8999-999999999999",
      }),
    },
    profileSection: {
      findFirst: async ({ where }) =>
        sections.find(
          (section) =>
            section.jobAssignmentId === where.jobAssignmentId &&
            section.kind === where.kind,
        ) ?? null,
      create: async ({ data }) => {
        const section = {
          id: "88888888-8888-4888-8888-888888888888",
          ...data,
        };
        sections.push(section);
        return section;
      },
      update: async ({ where, data }) => {
        const section = sections.find((item) => item.id === where.id);
        Object.assign(section, data);
        return section;
      },
    },
    profilePerformanceEntry: {
      deleteMany: async () => {
        performances = [];
      },
      createMany: async ({ data }) => {
        performances = data.map((item, index) => ({
          id: `performance-${index}`,
          evidenceFile: null,
          ...item,
        }));
      },
    },
    $queryRaw: async () => [],
  };
  const prisma = {
    ...tx,
    job: {
      findMany: async () => [job],
    },
    employeeJobAssignment: {
      ...tx.employeeJobAssignment,
      findMany: async () => [
        {
          ...assignment,
          profileSections: sections.map((section) => ({
            ...section,
            performanceEntries: performances,
            competencyEntries: [],
          })),
        },
      ],
    },
    $transaction: async (callback) => callback(tx),
  };

  await mountApp(prisma);

  const response = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/jobs/${assignmentId}/profile`,
    headers: { "x-user": userId },
    payload: {
      performance: {
        description: "شرح تکمیلی",
        performances: [
          {
            title: "بهبود فرایند",
            expectedResult: "کاهش زمان",
            actualResult: "۲۰ درصد کاهش",
            selfScore: 4,
            periodStart: "2025-01-01",
            periodEnd: "2025-06-30",
          },
        ],
      },
    },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(
    response.json().code,
    "JOB_POSITION_PROFILE_INPUT_FORBIDDEN",
  );
});

test("job assignment POST returns 403 without employees.write permission", async () => {
  await mountApp({
    userCompanyRole: { findFirst: async () => null },
    rolePermission: { findFirst: async () => null },
    employee: {
      findFirst: async () => ({
        id: employeeId,
        companyId,
        personId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      }),
    },
    job: { findMany: async () => [] },
    employeeJobAssignment: { findMany: async () => [] },
  });

  const response = await app.inject({
    method: "POST",
    url: "/api/me/profile/person/jobs",
    headers: { "x-user": userId },
    payload: {
      jobId,
      startDate: "2025-01-01",
    },
  });

  assert.equal(response.statusCode, 403);
});

test("job profile routes require authentication and reject stored experience fields", async () => {
  await createApp();

  const unauthenticated = await app.inject({
    method: "GET",
    url: "/api/me/profile/person/jobs",
  });
  assert.equal(unauthenticated.statusCode, 401);

  const withRemovedFields = await app.inject({
    method: "POST",
    url: "/api/me/profile/person/jobs",
    headers: { "x-user": userId },
    payload: {
      jobId,
      startDate: "2025-01-01",
      experienceYears: 4,
      proficiencyLevel: 3,
    },
  });

  assert.equal(withRemovedFields.statusCode, 400);

  const inactiveWithoutEndDate = await app.inject({
    method: "POST",
    url: "/api/me/profile/person/jobs",
    headers: { "x-user": userId },
    payload: {
      jobId,
      startDate: "2025-01-01",
      status: "INACTIVE",
    },
  });

  assert.equal(inactiveWithoutEndDate.statusCode, 400);
});
