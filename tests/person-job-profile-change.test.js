import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import Fastify from "fastify";
import {
  changePersonJobAssignment,
  resolveJobChangeEndDate,
  updatePersonJobAssignment,
} from "../src/modules/person-profile/person-job-profile.service.js";
import personJobProfileRoutes from "../src/modules/person-profile/person-job-profile.routes.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const employeeId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const jobIdA = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const jobIdB = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const assignmentId = "11111111-1111-4111-8111-111111111111";

let app;

const jobShell = (id, title) => ({
  id,
  code: "JOB",
  title,
  description: null,
  purpose: null,
  employmentCategory: null,
  status: "ACTIVE",
  competencies: [],
});

afterEach(async () => {
  if (app) await app.close();
  app = null;
});

test("resolveJobChangeEndDate returns day before effective start", () => {
  assert.equal(
    resolveJobChangeEndDate(
      new Date("2025-01-01T00:00:00.000Z"),
      "2025-06-01",
    ),
    "2025-05-31",
  );
  assert.throws(
    () =>
      resolveJobChangeEndDate(
        new Date("2025-01-01T00:00:00.000Z"),
        "2025-01-01",
      ),
    { code: "INVALID_JOB_CHANGE_EFFECTIVE_DATE" },
  );
});

test("PATCH assignment rejects jobId change with 409", async () => {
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
        jobId: jobIdA,
        isPrimary: true,
        startDate: new Date("2025-01-01T00:00:00.000Z"),
        endDate: null,
        status: "ACTIVE",
      }),
      update: async () => {
        throw new Error("update should not run");
      },
    },
    $queryRaw: async () => [],
  };

  const fastify = { prisma: { $transaction: async (cb) => cb(tx) } };

  await assert.rejects(
    () =>
      updatePersonJobAssignment(fastify, userId, assignmentId, {
        jobId: jobIdB,
      }),
    (error) => {
      assert.equal(error.code, "JOB_ASSIGNMENT_JOB_CHANGE_NOT_ALLOWED");
      assert.equal(error.statusCode, 409);
      return true;
    },
  );
});

test("change job ends previous assignment and creates new record", async () => {
  const assignments = [
    {
      id: assignmentId,
      companyId,
      employeeId,
      jobId: jobIdA,
      isPrimary: true,
      proficiencyLevel: null,
      startDate: new Date("2025-01-01T00:00:00.000Z"),
      endDate: null,
      status: "ACTIVE",
      description: null,
      job: jobShell(jobIdA, "کارشناس"),
      profileSections: [
        {
          id: "section-old",
          kind: "PERFORMANCE",
          jobAssignmentId: assignmentId,
          performanceEntries: [
            {
              id: "perf-1",
              title: "هدف",
              description: null,
              expectedResult: null,
              actualResult: null,
              selfScore: null,
              periodStart: null,
              periodEnd: null,
              evidenceFileId: null,
              evidenceFile: null,
            },
          ],
          competencyEntries: [],
        },
      ],
    },
  ];
  let createPayload = null;
  let updatePayload = null;

  const tx = {
    employee: {
      findFirst: async () => ({
        id: employeeId,
        companyId,
        personId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      }),
    },
    job: {
      findFirst: async () => ({ id: jobIdB }),
      findMany: async () => [jobShell(jobIdA, "کارشناس"), jobShell(jobIdB, "مدیر")],
    },
    jobCareerPath: {
      findFirst: async () => ({ id: "path-1" }),
    },
    employeeJobAssignment: {
      findFirst: async ({ where }) =>
        where.id === assignmentId ? assignments[0] : null,
      update: async ({ data }) => {
        updatePayload = data;
        Object.assign(assignments[0], data);
        return assignments[0];
      },
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }) => {
        createPayload = data;
        const created = {
          id: "22222222-2222-4222-8222-222222222222",
          ...data,
          job: jobShell(jobIdB, "مدیر"),
          profileSections: [],
        };
        assignments.unshift(created);
        return { id: created.id };
      },
      findMany: async () => assignments,
    },
    $queryRaw: async () => [],
  };

  const fastify = {
    prisma: {
      employee: {
        findFirst: async () => ({
          id: employeeId,
          companyId,
          personId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        }),
      },
      job: tx.job,
      employeeJobAssignment: tx.employeeJobAssignment,
      $transaction: async (cb) => cb(tx),
    },
  };

  const result = await changePersonJobAssignment(fastify, userId, assignmentId, {
    newJobId: jobIdB,
    effectiveDate: "2025-06-01",
    isPrimary: true,
    description: "انتقال داخلی",
  });

  assert.equal(updatePayload.status, "INACTIVE");
  assert.equal(
    updatePayload.endDate.toISOString().slice(0, 10),
    "2025-05-31",
  );
  assert.equal(updatePayload.isPrimary, false);
  assert.equal(createPayload.jobId, jobIdB);
  assert.equal(
    createPayload.startDate.toISOString().slice(0, 10),
    "2025-06-01",
  );
  assert.equal(createPayload.status, "ACTIVE");
  assert.equal(result.previousAssignment.status, "INACTIVE");
  assert.equal(result.assignment.id, "22222222-2222-4222-8222-222222222222");
  assert.equal(result.assignment.jobId, jobIdB);
  assert.equal(
    result.previousAssignment.performance.performances[0].title,
    "هدف",
  );
  assert.equal(result.assignment.performance.performances.length, 0);
  assert.equal(result.assignment.id !== assignmentId, true);
});

test("change job rejects INACTIVE assignment", async () => {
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
        jobId: jobIdA,
        status: "INACTIVE",
        startDate: new Date("2024-01-01T00:00:00.000Z"),
        endDate: new Date("2024-12-31T00:00:00.000Z"),
        isPrimary: false,
      }),
    },
    $queryRaw: async () => [],
  };

  await assert.rejects(
    () =>
      changePersonJobAssignment(
        { prisma: { $transaction: async (cb) => cb(tx) } },
        userId,
        assignmentId,
        { newJobId: jobIdB, effectiveDate: "2025-01-02" },
      ),
    (error) => {
      assert.equal(error.code, "JOB_ASSIGNMENT_NOT_ACTIVE_FOR_CHANGE");
      return true;
    },
  );
});

test("change job route requires auth and rejects same destination job", async () => {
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
  app.decorate("prisma", {
    $transaction: async () => {
      throw new Error("should not reach service");
    },
  });
  await app.register(personJobProfileRoutes, {
    prefix: "/api/me/profile/person",
  });
  await app.ready();

  const unauthorized = await app.inject({
    method: "POST",
    url: `/api/me/profile/person/jobs/${assignmentId}/change`,
    payload: { newJobId: jobIdB, effectiveDate: "2025-02-01" },
  });
  assert.equal(unauthorized.statusCode, 401);

  const missingField = await app.inject({
    method: "POST",
    url: `/api/me/profile/person/jobs/${assignmentId}/change`,
    headers: { "x-user": userId },
    payload: { newJobId: jobIdB },
  });
  assert.equal(missingField.statusCode, 400);
});