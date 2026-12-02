import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import jobRoutes from "../src/modules/jobs/job.routes.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const otherCompanyId = "22222222-2222-4222-8222-222222222222";
const jobId = "33333333-3333-4333-8333-333333333333";
const otherJobId = "44444444-4444-4444-8444-444444444444";
const competencyId = "55555555-5555-4555-8555-555555555555";
const secondCompetencyId = "66666666-6666-4666-8666-666666666666";
const foreignCompetencyId = "77777777-7777-4777-8777-777777777777";
const levelId = "88888888-8888-4888-8888-888888888888";
const secondLevelId = "99999999-9999-4999-8999-999999999999";
const foreignLevelId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const competencies = [
  {
    id: competencyId,
    companyId,
    name: "Backend",
    description: "API development",
    competencyType: "SPECIALIZED",
    status: "ACTIVE",
  },
  {
    id: secondCompetencyId,
    companyId,
    name: "Database",
    description: null,
    competencyType: "SPECIALIZED",
    status: "ACTIVE",
  },
  {
    id: foreignCompetencyId,
    companyId: otherCompanyId,
    name: "Foreign",
    description: null,
    competencyType: "GENERAL",
    status: "ACTIVE",
  },
];

const levels = [
  {
    id: levelId,
    competencyId,
    level: 2,
    title: "Intermediate",
    description: null,
  },
  {
    id: secondLevelId,
    competencyId: secondCompetencyId,
    level: 3,
    title: "Advanced",
    description: "Can work independently",
  },
  {
    id: foreignLevelId,
    competencyId: foreignCompetencyId,
    level: 1,
    title: "Basic",
    description: null,
  },
];

function createStore({
  isCompanyAdmin = true,
  jobCompanyId = companyId,
  initialMappings = [],
  failCreateMany = false,
} = {}) {
  let mappings = initialMappings.map((item) => ({ ...item }));

  const prisma = {
    userCompanyRole: {
      findMany: async () =>
        isCompanyAdmin ? [{ companyId }] : [],
    },
    job: {
      findFirst: async ({ where }) =>
        where.id === jobId && where.companyId === jobCompanyId
          ? { id: jobId }
          : null,
    },
    competency: {
      findMany: async ({ where }) =>
        competencies
          .filter(
            (item) =>
              item.companyId === where.companyId &&
              item.status === where.status &&
              where.id.in.includes(item.id),
          )
          .map(({ id }) => ({ id })),
    },
    competencyLevel: {
      findMany: async ({ where }) =>
        levels
          .filter(
            (item) =>
              where.id.in.includes(item.id) &&
              where.competencyId.in.includes(item.competencyId),
          )
          .map(({ id, competencyId }) => ({ id, competencyId })),
    },
    jobCompetency: {
      findMany: async ({ where }) =>
        mappings
          .filter(
            (item) =>
              item.companyId === where.companyId && item.jobId === where.jobId,
          )
          .map((item) => {
            const competency = competencies.find(
              ({ id }) => id === item.competencyId,
            );
            const requiredLevel = levels.find(
              ({ id }) => id === item.requiredLevelId,
            );

            return {
              id: item.id,
              competencyId: item.competencyId,
              requiredLevelId: item.requiredLevelId,
              importance: item.importance,
              weight: item.weight,
              description: item.description,
              competency: {
                id: competency.id,
                name: competency.name,
                description: competency.description,
                competencyType: competency.competencyType,
                status: competency.status,
              },
              requiredLevel: {
                id: requiredLevel.id,
                level: requiredLevel.level,
                title: requiredLevel.title,
                description: requiredLevel.description,
              },
            };
          })
          .sort((left, right) =>
            left.competency.name.localeCompare(right.competency.name),
          ),
      deleteMany: async ({ where }) => {
        const previousCount = mappings.length;
        mappings = mappings.filter(
          (item) =>
            item.companyId !== where.companyId || item.jobId !== where.jobId,
        );
        return { count: previousCount - mappings.length };
      },
      createMany: async ({ data }) => {
        if (failCreateMany) {
          const error = new Error("Foreign key constraint failed");
          error.code = "P2003";
          throw error;
        }

        mappings.push(
          ...data.map((item, index) => ({
            id: `mapping-${Date.now()}-${index}`,
            ...item,
          })),
        );
        return { count: data.length };
      },
    },
  };

  prisma.$transaction = async (callback) => {
    const snapshot = mappings.map((item) => ({ ...item }));
    try {
      return await callback(prisma);
    } catch (error) {
      mappings = snapshot;
      throw error;
    }
  };

  return {
    prisma,
    getMappings: () => mappings,
  };
}

async function createApp(options = {}) {
  const store = createStore(options);
  const app = Fastify();

  app.decorateRequest("auth", null);
  app.decorate("authenticate", async (request) => {
    request.auth = { userId: "test-user" };
  });
  app.decorate("prisma", store.prisma);
  await app.register(jobRoutes, { prefix: "/api/company/jobs" });

  return { app, ...store };
}

const competencyRequest = (items) => ({
  method: "PUT",
  url: `/api/company/jobs/${jobId}/competencies`,
  payload: { competencies: items },
});

test("GET returns competency requirements for a job in the company", async (t) => {
  const { app } = await createApp({
    initialMappings: [
      {
        id: "mapping-1",
        companyId,
        jobId,
        competencyId,
        requiredLevelId: levelId,
        importance: "ESSENTIAL",
        weight: 25.5,
        description: "Required for the role",
      },
    ],
  });
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: `/api/company/jobs/${jobId}/competencies`,
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().data[0], {
    id: "mapping-1",
    competencyId,
    requiredLevelId: levelId,
    importance: "ESSENTIAL",
    weight: 25.5,
    description: "Required for the role",
    competency: {
      id: competencyId,
      name: "Backend",
      description: "API development",
      competencyType: "SPECIALIZED",
      status: "ACTIVE",
    },
    requiredLevel: {
      id: levelId,
      level: 2,
      title: "Intermediate",
      description: null,
    },
  });
});

test("PUT creates and replaces the complete requirement set", async (t) => {
  const { app, getMappings } = await createApp({
    initialMappings: [
      {
        id: "old-mapping",
        companyId,
        jobId,
        competencyId,
        requiredLevelId: levelId,
        importance: "IMPORTANT",
      },
    ],
  });
  t.after(() => app.close());

  const createResponse = await app.inject(
    competencyRequest([
      {
        competencyId,
        requiredLevelId: levelId,
        importance: "ESSENTIAL",
        weight: 12.35,
        description: "Keep",
      },
      {
        competencyId: secondCompetencyId,
        requiredLevelId: secondLevelId,
      },
    ]),
  );

  assert.equal(createResponse.statusCode, 200);
  assert.equal(createResponse.json().data.length, 2);
  assert.equal(createResponse.json().data[0].importance, "ESSENTIAL");
  assert.equal(createResponse.json().data[0].weight, 12.35);

  const replaceResponse = await app.inject(
    competencyRequest([
      {
        competencyId: secondCompetencyId,
        requiredLevelId: secondLevelId,
        importance: "PREFERRED",
      },
    ]),
  );

  assert.equal(replaceResponse.statusCode, 200);
  assert.equal(replaceResponse.json().data.length, 1);
  assert.equal(replaceResponse.json().data[0].competencyId, secondCompetencyId);
  assert.equal(getMappings().length, 1);

  const clearResponse = await app.inject(competencyRequest([]));
  assert.equal(clearResponse.statusCode, 200);
  assert.deepEqual(clearResponse.json().data, []);
  assert.equal(getMappings().length, 0);
});

test("PUT rejects foreign competencies and mismatched levels without deleting existing data", async (t) => {
  const initialMappings = [
    {
      id: "preserved-mapping",
      companyId,
      jobId,
      competencyId,
      requiredLevelId: levelId,
      importance: "IMPORTANT",
    },
  ];
  const { app, getMappings } = await createApp({ initialMappings });
  t.after(() => app.close());

  const foreignCompetencyResponse = await app.inject(
    competencyRequest([
      {
        competencyId: foreignCompetencyId,
        requiredLevelId: foreignLevelId,
      },
    ]),
  );
  assert.equal(foreignCompetencyResponse.statusCode, 400);
  assert.deepEqual(getMappings(), initialMappings);

  const invalidLevelResponse = await app.inject(
    competencyRequest([
      {
        competencyId,
        requiredLevelId: secondLevelId,
      },
    ]),
  );
  assert.equal(invalidLevelResponse.statusCode, 400);
  assert.deepEqual(getMappings(), initialMappings);
});

test("PUT rolls back deletion if persisting the new set fails", async (t) => {
  const initialMappings = [
    {
      id: "preserved-mapping",
      companyId,
      jobId,
      competencyId,
      requiredLevelId: levelId,
      importance: "IMPORTANT",
    },
  ];
  const { app, getMappings } = await createApp({
    initialMappings,
    failCreateMany: true,
  });
  t.after(() => app.close());

  const response = await app.inject(
    competencyRequest([
      {
        competencyId,
        requiredLevelId: levelId,
        importance: "ESSENTIAL",
      },
    ]),
  );

  assert.equal(response.statusCode, 400);
  assert.deepEqual(getMappings(), initialMappings);
});

test("PUT rejects duplicates and values outside the Prisma enum/decimal limits", async (t) => {
  const { app } = await createApp();
  t.after(() => app.close());

  const duplicateResponse = await app.inject(
    competencyRequest([
      { competencyId, requiredLevelId: levelId },
      { competencyId, requiredLevelId: levelId },
    ]),
  );
  assert.equal(duplicateResponse.statusCode, 409);

  const invalidImportanceResponse = await app.inject(
    competencyRequest([
      {
        competencyId,
        requiredLevelId: levelId,
        importance: "LOW",
      },
    ]),
  );
  assert.equal(invalidImportanceResponse.statusCode, 400);

  const invalidWeightResponse = await app.inject(
    competencyRequest([
      {
        competencyId,
        requiredLevelId: levelId,
        weight: 100000000,
      },
    ]),
  );
  assert.equal(invalidWeightResponse.statusCode, 400);

  const invalidPrecisionResponse = await app.inject(
    competencyRequest([
      {
        competencyId,
        requiredLevelId: levelId,
        weight: 1.001,
      },
    ]),
  );
  assert.equal(invalidPrecisionResponse.statusCode, 400);
});

test("company admins cannot access another company's job or use the API without the role", async (t) => {
  const foreignJobApp = await createApp({ jobCompanyId: otherCompanyId });
  t.after(() => foreignJobApp.app.close());

  const foreignJobResponse = await foreignJobApp.app.inject({
    method: "GET",
    url: `/api/company/jobs/${jobId}/competencies`,
  });
  assert.equal(foreignJobResponse.statusCode, 404);

  const unauthorizedApp = await createApp({ isCompanyAdmin: false });
  t.after(() => unauthorizedApp.app.close());

  const unauthorizedResponse = await unauthorizedApp.app.inject(
    competencyRequest([]),
  );
  assert.equal(unauthorizedResponse.statusCode, 403);
});

test("GET does not expose requirements for a job outside the tenant", async (t) => {
  const { app } = await createApp({ jobCompanyId: otherCompanyId });
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: `/api/company/jobs/${otherJobId}/competencies`,
  });

  assert.equal(response.statusCode, 404);
});
