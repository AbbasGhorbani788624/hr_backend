import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import Fastify from "fastify";
import personJobProfileRoutes from "../src/modules/person-profile/person-job-profile.routes.js";
import {
  createPersonJobAssignment,
  getPersonJobProfile,
  updatePersonJobAssignment,
} from "../src/modules/person-profile/person-job-profile.service.js";

const proficiencyLevels = [
  "BEGINNER",
  "BASIC",
  "INTERMEDIATE",
  "ADVANCED",
  "EXPERT",
];
const jobId = "2e0d9ba4-3070-4dc1-b9a0-c1054473ae4c";
const assignmentId = "13f6e5ec-0165-49f7-8fa4-b1e9189d8bd4";

let app;

function createProfilePrisma(initialProficiencyLevel = null) {
  const job = {
    id: jobId,
    code: null,
    title: "Test job",
    description: null,
    purpose: null,
    employmentCategory: null,
    status: "ACTIVE",
    competencies: [],
  };
  let assignment = {
    id: assignmentId,
    companyId: "company-id",
    employeeId: "employee-id",
    jobId,
    isPrimary: false,
    proficiencyLevel: initialProficiencyLevel,
    startDate: new Date("2020-01-01T00:00:00.000Z"),
    endDate: null,
    status: "ACTIVE",
    description: null,
    job,
    profileSections: [],
  };

  const prisma = {
    userCompanyRole: {
      findFirst: async () => ({ id: "role-1" }),
    },
    rolePermission: {
      findFirst: async () => ({ id: "perm-1" }),
    },
    employee: {
      findFirst: async () => ({
        id: "employee-id",
        companyId: "company-id",
        personId: "person-id",
      }),
    },
    job: {
      findFirst: async () => ({ id: jobId }),
      findMany: async () => [job],
    },
    employeeJobAssignment: {
      create: async ({ data }) => {
        assignment = { ...assignment, ...data, id: assignmentId, job };
        return { id: assignmentId };
      },
      findFirst: async () => assignment,
      findMany: async () => [assignment],
      update: async ({ data }) => {
        assignment = { ...assignment, ...data };
        return assignment;
      },
    },
    $queryRaw: async () => [],
    $transaction: async (callback) => callback(prisma),
  };

  return {
    prisma,
    getAssignment: () => assignment,
  };
}

before(async () => {
  const { prisma } = createProfilePrisma();
  app = Fastify();
  app.decorate("authenticate", async (request) => {
    request.auth = { userId: "user-id" };
  });
  app.decorate("prisma", prisma);
  await app.register(personJobProfileRoutes, {
    prefix: "/api/me/profile/person",
  });
  await app.ready();
});

after(async () => {
  await app.close();
});

test("POST accepts each supported job proficiency level", async () => {
  for (const proficiencyLevel of proficiencyLevels) {
    const response = await app.inject({
      method: "POST",
      url: "/api/me/profile/person/jobs",
      headers: { "x-user": "user-id" },
      payload: {
        jobId,
        startDate: "2026-01-01",
        proficiencyLevel,
      },
    });

    assert.equal(response.statusCode, 201, proficiencyLevel);
  }
});

test("POST allows proficiency level to be omitted or null", async () => {
  for (const payload of [
    { jobId, startDate: "2026-01-01" },
    { jobId, startDate: "2026-01-01", proficiencyLevel: null },
  ]) {
    const response = await app.inject({
      method: "POST",
      url: "/api/me/profile/person/jobs",
      headers: { "x-user": "user-id" },
      payload,
    });

    assert.equal(response.statusCode, 201);
  }
});

test("PATCH accepts and clears job proficiency level", async () => {
  for (const proficiencyLevel of [...proficiencyLevels, null]) {
    const response = await app.inject({
      method: "PATCH",
      url: `/api/me/profile/person/jobs/${assignmentId}`,
      headers: { "x-user": "user-id" },
      payload: { proficiencyLevel },
    });

    assert.equal(response.statusCode, 200, String(proficiencyLevel));
  }
});

test("POST and PATCH reject unsupported proficiency values", async () => {
  const postResponse = await app.inject({
    method: "POST",
    url: "/api/me/profile/person/jobs",
    headers: { "x-user": "user-id" },
    payload: {
      jobId,
      startDate: "2026-01-01",
      proficiencyLevel: "PROFICIENT",
    },
  });
  const patchResponse = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/jobs/${assignmentId}`,
    headers: { "x-user": "user-id" },
    payload: { proficiencyLevel: 6 },
  });

  assert.equal(postResponse.statusCode, 400);
  assert.equal(patchResponse.statusCode, 400);
});

test("GET profile returns proficiency level for each job assignment", async () => {
  const { prisma } = createProfilePrisma("ADVANCED");
  const profile = await getPersonJobProfile({ prisma }, "user-id");

  assert.equal(profile.assignments[0].proficiencyLevel, "ADVANCED");
});

test("create persists and returns the proficiency level", async () => {
  const { prisma, getAssignment } = createProfilePrisma();
  const result = await createPersonJobAssignment(
    { prisma },
    "user-id",
    {
      jobId,
      startDate: "2020-01-01",
      proficiencyLevel: "INTERMEDIATE",
    },
  );

  assert.equal(getAssignment().proficiencyLevel, "INTERMEDIATE");
  assert.equal(result.proficiencyLevel, "INTERMEDIATE");
});

test("update changes the proficiency level and returns it", async () => {
  const { prisma, getAssignment } = createProfilePrisma("BASIC");
  const result = await updatePersonJobAssignment(
    { prisma },
    "user-id",
    assignmentId,
    { proficiencyLevel: "EXPERT" },
  );

  assert.equal(getAssignment().proficiencyLevel, "EXPERT");
  assert.equal(result.proficiencyLevel, "EXPERT");
});
