import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import personProfileRoutes from "../src/modules/person-profile/personProfile.routes.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const personId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const employeeId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

let app;
let employee;
let person;
let educations;
let experiences;
let trainings;
let sections;
let performanceEntries;
let competencyEntries;
let catalogCompetencies;
let companyCompetencies;
let competencyLevels;

beforeEach(async () => {
  person = {
    id: personId,
    firstName: "علی",
    lastName: "رضایی",
    fatherName: null,
    nationalCode: null,
    birthDate: null,
    phone: null,
    description: null,
    resume: null,
  };
  employee = {
    id: employeeId,
    companyId,
    personId,
    employeeCode: "EMP-1",
    employmentType: "PERMANENT",
    employmentStatus: "ACTIVE",
    hireDate: new Date("2026-01-01T00:00:00.000Z"),
    terminationDate: null,
    contractStartDate: null,
    contractEndDate: null,
  };
  educations = [];
  experiences = [];
  trainings = [];
  sections = [];
  performanceEntries = [];
  competencyEntries = [];
  catalogCompetencies = [];
  companyCompetencies = [];
  competencyLevels = [];

  const prisma = {
    employee: {
      findFirst: async ({ where }) =>
        where.person?.user?.id === userId
          ? employee
          : where.companyId
            ? null
            : null,
      findUnique: async () => ({ ...employee, person }),
      update: async ({ data }) => Object.assign(employee, data),
    },
    person: {
      findUnique: async () => person,
      findFirst: async () => null,
      update: async ({ data }) => Object.assign(person, data),
    },
    employeeEducation: {
      findMany: async () => educations,
      deleteMany: async () => {
        educations = [];
      },
      createMany: async ({ data }) => {
        educations = data.map((item, index) => ({
          id: `education-${index}`,
          ...item,
        }));
      },
    },
    employeeExperience: {
      findMany: async () => experiences,
      deleteMany: async () => {
        experiences = [];
      },
      createMany: async ({ data }) => {
        experiences = data.map((item, index) => ({
          id: `experience-${index}`,
          ...item,
        }));
      },
    },
    employeeTraining: {
      findMany: async () => trainings,
      deleteMany: async () => {
        trainings = [];
      },
      createMany: async ({ data }) => {
        trainings = data.map((item, index) => ({
          id: `training-${index}`,
          ...item,
        }));
      },
    },
    employeeProfile: {
      upsert: async () => ({
        id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      }),
    },
    profileSection: {
      findFirst: async ({ where }) => {
        const section = sections.find(
          (item) =>
            item.subject === where.subject &&
            item.kind === where.kind &&
            item.employeeId === employeeId,
        );
        if (section) {
          if (where.kind === "PERFORMANCE") {
            return { ...section, performanceEntries };
          }
          if (where.kind === "COMPETENCY") {
            return { ...section, competencyEntries };
          }
        }
        return section ?? null;
      },
      create: async ({ data }) => {
        const section = {
          id: `section-${data.kind}`,
          ...data,
          performanceEntries: [],
          competencyEntries: [],
        };
        sections.push(section);
        return section;
      },
      update: async ({ data, where }) => {
        const section = sections.find((item) => item.id === where.id);
        Object.assign(section, data);
        return section;
      },
    },
    profilePerformanceEntry: {
      deleteMany: async () => {
        performanceEntries = [];
      },
      createMany: async ({ data }) => {
        performanceEntries = data.map((item, index) => ({
          id: `performance-${index}`,
          evidenceFileId: null,
          ...item,
        }));
      },
    },
    profileCompetencyEntry: {
      deleteMany: async () => {
        competencyEntries = [];
      },
      createMany: async ({ data }) => {
        competencyEntries = data.map((item, index) => ({
          id: `competency-entry-${index}`,
          ...item,
          competency: catalogCompetencies.find(
            (competency) => competency.id === item.competencyId,
          ),
          selfLevel: competencyLevels.find(
            (level) => level.id === item.selfLevelId,
          ),
        }));
      },
    },
    companyCompetency: {
      findMany: async ({ where }) =>
        companyCompetencies.filter(
          (item) => item.companyId === where.companyId,
        ),
    },
    competency: {
      findMany: async ({ where }) =>
        catalogCompetencies.filter(
          (item) =>
            item.companyId === where.companyId &&
            item.status === where.status &&
            (!where.id || where.id.in.includes(item.id)),
        ),
    },
    competencyLevel: {
      findMany: async ({ where }) =>
        competencyLevels.filter(
          (level) =>
            where.id.in.includes(level.id) &&
            where.competencyId.in.includes(level.competencyId),
        ),
    },
    $transaction: async (callback) => callback(prisma),
  };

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
  app.decorate("prisma", prisma);
  app.setErrorHandler((error, request, reply) =>
    reply.code(error.statusCode ?? 400).send({
      success: false,
      message: error.message,
      code: error.code ?? "VALIDATION_ERROR",
      ...(error.errors ? { errors: error.errors } : {}),
    }),
  );
  await app.register(personProfileRoutes, {
    prefix: "/api/me/profile/person",
  });
  await app.ready();
});

afterEach(async () => {
  if (app) await app.close();
});

const requestAs = (method, url, payload, user = userId) =>
  app.inject({
    method,
    url,
    ...(user ? { headers: { "x-user": user } } : {}),
    ...(payload !== undefined ? { payload } : {}),
  });

test("six person profile routes require authentication and return basic data", async () => {
  const routes = [
    ["GET", "/api/me/profile/person/basic"],
    ["PATCH", "/api/me/profile/person/basic"],
    ["GET", "/api/me/profile/person/competencies"],
    ["PATCH", "/api/me/profile/person/competencies"],
    ["GET", "/api/me/profile/person/performance"],
    ["PATCH", "/api/me/profile/person/performance"],
  ];

  for (const [method, url] of routes) {
    const payload =
      method === "PATCH"
        ? method === "PATCH" && url.endsWith("/basic")
          ? { firstName: "علی" }
          : method === "PATCH" && url.endsWith("/competencies")
            ? { educations: [] }
            : { description: null }
        : undefined;
    const response = await requestAs(method, url, payload, null);
    assert.equal(response.statusCode, 401);
  }

  const basic = await requestAs("GET", "/api/me/profile/person/basic");
  assert.equal(basic.statusCode, 200);
  assert.equal(basic.json().data.id, personId);
  assert.equal(basic.json().data.employeeCode, "EMP-1");
});

test("basic patch is partial and rejects prohibited ids", async () => {
  const partial = await requestAs("PATCH", "/api/me/profile/person/basic", {
    firstName: "محمد",
  });
  assert.equal(partial.statusCode, 200);
  assert.equal(partial.json().data.firstName, "محمد");
  assert.equal(partial.json().data.lastName, "رضایی");

  const forbidden = await requestAs("PATCH", "/api/me/profile/person/basic", {
    employeeId,
  });
  assert.equal(forbidden.statusCode, 400);
});

test("competency arrays replace independently and empty arrays clear only their set", async () => {
  experiences = [{ id: "old", jobTitle: "Old", isCurrent: false }];
  trainings = [{ id: "old-training", title: "Old training" }];

  const replaceExperience = await requestAs(
    "PATCH",
    "/api/me/profile/person/competencies",
    {
      experiences: [
        {
          experienceType: "FREELANCE",
          jobTitle: "Frontend Developer",
          isCurrent: true,
          endDate: null,
        },
      ],
    },
  );
  assert.equal(replaceExperience.statusCode, 200);
  assert.equal(experiences.length, 1);
  assert.equal(trainings.length, 1);

  const clearTraining = await requestAs(
    "PATCH",
    "/api/me/profile/person/competencies",
    { trainings: [] },
  );
  assert.equal(clearTraining.statusCode, 200);
  assert.equal(trainings.length, 0);
  assert.equal(experiences.length, 1);
});

test("active company catalog competencies are available without a company expectation", async () => {
  const competencyId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const levelId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  competencyLevels = [
    {
      id: levelId,
      competencyId,
      level: 1,
      title: "پایه",
      description: null,
    },
  ];
  catalogCompetencies = [
    {
      id: competencyId,
      companyId,
      status: "ACTIVE",
      name: "حل مسئله",
      description: null,
      competencyType: "GENERAL",
      levels: competencyLevels,
    },
    {
      id: "11111111-1111-4111-8111-111111111111",
      companyId,
      status: "INACTIVE",
      name: "غیرفعال",
      levels: [],
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      companyId: "33333333-3333-4333-8333-333333333333",
      status: "ACTIVE",
      name: "شرکت دیگر",
      levels: [],
    },
  ];

  const available = await requestAs(
    "GET",
    "/api/me/profile/person/competencies",
  );
  assert.equal(available.statusCode, 200);
  assert.deepEqual(
    available.json().data.availableCompetencies.map(({ competencyId: id }) => id),
    [competencyId],
  );
  assert.equal(
    available.json().data.availableCompetencies[0].expectedLevelId,
    null,
  );

  const saved = await requestAs(
    "PATCH",
    "/api/me/profile/person/competencies",
    {
      competencies: [
        {
          competencyId,
          selfLevelId: levelId,
          evidence: "نمونه واقعی",
        },
      ],
    },
  );
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.json().data.competencies[0].competencyId, competencyId);
  assert.equal(saved.json().data.competencies[0].source, "SELF_DECLARED");
});

test("person competency description is patchable independently", async () => {
  const saved = await requestAs(
    "PATCH",
    "/api/me/profile/person/competencies",
    { competencyDescription: "توضیحات کلی شایستگی‌ها" },
  );
  assert.equal(saved.statusCode, 200);
  assert.equal(
    saved.json().data.competencyDescription,
    "توضیحات کلی شایستگی‌ها",
  );

  const loaded = await requestAs("GET", "/api/me/profile/person/competencies");
  assert.equal(
    loaded.json().data.competencyDescription,
    "توضیحات کلی شایستگی‌ها",
  );
});

test("performance description and entries are patchable atomically", async () => {
  const changed = await requestAs(
    "PATCH",
    "/api/me/profile/person/performance",
    {
      description: "توضیحات عملکرد",
      performances: [
        {
          title: "افزایش کیفیت",
          selfScore: 4,
          periodStart: "2026-01-01",
          periodEnd: "2026-06-30",
        },
      ],
    },
  );
  assert.equal(changed.statusCode, 200);
  assert.equal(changed.json().data.description, "توضیحات عملکرد");
  assert.equal(changed.json().data.performances.length, 1);

  const invalid = await requestAs(
    "PATCH",
    "/api/me/profile/person/performance",
    {
      performances: [
        {
          title: "نامعتبر",
          selfScore: 6,
        },
      ],
    },
  );
  assert.equal(invalid.statusCode, 400);

  const clear = await requestAs(
    "PATCH",
    "/api/me/profile/person/performance",
    { performances: [] },
  );
  assert.equal(clear.statusCode, 200);
  assert.equal(clear.json().data.performances.length, 0);
});
