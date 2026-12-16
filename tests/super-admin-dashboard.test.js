import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import superAdminRoutes from "../src/modules/super-admin/super-admin.routes.js";
import { getDashboardOverview } from "../src/modules/super-admin/dashboard/dashboard.service.js";

const now = new Date("2026-03-15T12:00:00.000Z");
const createdAt = new Date("2026-03-10T09:30:00.000Z");
const companyId = "11111111-1111-4111-8111-111111111111";

let app;
let countQueries;
let trendQueries;
let recentCompany;
let auditQuery;
let shouldReturnNoData;
let shouldFailLatestUsers;

const createPrisma = () => ({
  userCompanyRole: {
    findFirst: async ({ where }) =>
      where.userId === "super-admin" &&
      where.companyId === null &&
      where.role.is.code === "SUPER_ADMIN"
        ? { id: "super-admin-assignment" }
        : null,
  },
  company: {
    count: async ({ where } = {}) => {
      countQueries.company.push(where ?? {});
      if (shouldReturnNoData) return 0;
      if (where?.createdAt) return 1;
      if (where?.isActive === true) return 3;
      if (where?.isActive === false) return 2;
      return 5;
    },
    findMany: async () => (shouldReturnNoData ? [] : [recentCompany]),
  },
  user: {
    count: async ({ where } = {}) => {
      countQueries.user.push(where ?? {});
      if (shouldReturnNoData) return 0;
      if (where?.isActive === true) return 8;
      if (where?.isActive === false) return 2;
      if (where?.companyRoles) return 1;
      if (where?.AND) return 2;
      if (where?.NOT) return 7;
      return 10;
    },
    findMany: async () => {
      if (shouldFailLatestUsers) {
        throw new Error("latest users query failed");
      }
      return shouldReturnNoData
        ? []
        : [
            {
              id: "user-1",
              username: "latest.user",
              isActive: true,
              createdAt,
            },
          ];
    },
  },
  auditLog: {
    findMany: async (args) => {
      auditQuery = args;
      return shouldReturnNoData
        ? []
        : [
            {
              id: "audit-1",
              action: "COMPANY_CREATED",
              createdAt,
              company: { id: companyId, name: "شرکت نمونه" },
              user: { id: "super-admin", username: "admin" },
            },
          ];
    },
  },
  $queryRaw: async (strings, ...values) => {
    const query = strings.join(" ");
    trendQueries.push({ query, values });
    if (shouldReturnNoData) return [];
    if (query.includes('"companies"')) {
      return [
        { month: new Date("2025-04-01T00:00:00.000Z"), count: 2 },
        { month: new Date("2026-03-01T00:00:00.000Z"), count: 4 },
      ];
    }
    return [{ month: new Date("2026-03-01T00:00:00.000Z"), count: 6 }];
  },
});

beforeEach(async () => {
  countQueries = { company: [], user: [] };
  trendQueries = [];
  recentCompany = {
    id: companyId,
    name: "شرکت نمونه",
    isActive: true,
    createdAt,
  };
  auditQuery = null;
  shouldReturnNoData = false;
  shouldFailLatestUsers = false;

  app = Fastify({ logger: false });
  app.decorate("authenticate", async (request, reply) => {
    const userId = request.headers["x-user"];
    if (!userId) {
      return reply.code(401).send({
        success: false,
        message: "احراز هویت انجام نشد",
        code: "UNAUTHORIZED",
      });
    }
    request.auth = { userId };
  });
  app.decorate("prisma", createPrisma());
  app.setErrorHandler((error, request, reply) =>
    reply.code(error.statusCode ?? 500).send({
      success: false,
      message: error.message,
      code: error.code ?? "INTERNAL_ERROR",
    }),
  );
  await app.register(superAdminRoutes);
  await app.ready();
});

afterEach(async () => {
  if (app) await app.close();
});

const getOverview = (userId) =>
  app.inject({
    method: "GET",
    url: "/api/super-admin/dashboard/overview",
    ...(userId ? { headers: { "x-user": userId } } : {}),
  });

test("dashboard counts distinct users and separates system role groups", async () => {
  const body = await getDashboardOverview(createPrisma(), now);

  const { companies, users } = body;
  assert.equal(companies.total, 5);
  assert.equal(companies.active, 3);
  assert.equal(companies.inactive, 2);
  assert.equal(companies.createdRecently, 1);
  assert.deepEqual(companies.recent, [recentCompany]);
  assert.equal(users.total, 10);
  assert.equal(users.active, 8);
  assert.equal(users.inactive, 2);
  assert.equal(users.superAdmins, 1);
  assert.equal(users.companyAdmins, 2);
  assert.equal(users.regularUsers, 7);
  assert.equal(
    users.superAdmins + users.companyAdmins + users.regularUsers,
    users.total,
  );
  assert.ok(countQueries.user.some((where) => where.companyRoles?.some));
  assert.ok(
    countQueries.user.some(
      (where) =>
        where.AND?.[0]?.companyRoles?.some &&
        where.AND?.[1]?.NOT?.companyRoles?.some,
    ),
  );
  assert.deepEqual(Object.keys(auditQuery.select).sort(), [
    "action",
    "company",
    "createdAt",
    "id",
    "user",
  ]);
  assert.ok(
    countQueries.user.some(
      (where) =>
        Array.isArray(where.NOT) &&
        where.NOT.some((item) => item.companyRoles?.some),
    ),
  );
});

test("dashboard uses the last 30 days and fills a 12-month UTC trend", async () => {
  const body = await getDashboardOverview(createPrisma(), now);
  const recentCountQuery = countQueries.company.find((where) => where.createdAt);

  assert.equal(
    recentCountQuery.createdAt.gte.toISOString(),
    "2026-02-13T12:00:00.000Z",
  );
  assert.equal(recentCountQuery.createdAt.lte.toISOString(), now.toISOString());
  assert.equal(body.period.recentDays, 30);
  assert.equal(body.period.trendMonths, 12);
  assert.ok(
    trendQueries.every(
      ({ values }) =>
        values[0].toISOString() === "2025-04-01T00:00:00.000Z" &&
        values[1].toISOString() === "2026-04-01T00:00:00.000Z",
    ),
  );
  assert.equal(body.companies.creationTrend.length, 12);
  assert.deepEqual(body.companies.creationTrend[0], {
    month: "2025-04",
    count: 2,
  });
  assert.deepEqual(body.companies.creationTrend[1], {
    month: "2025-05",
    count: 0,
  });
  assert.deepEqual(body.companies.creationTrend.at(-1), {
    month: "2026-03",
    count: 4,
  });
  assert.deepEqual(body.users.creationTrend.at(-1), {
    month: "2026-03",
    count: 6,
  });
});

test("dashboard returns zero counts and empty lists when no records exist", async () => {
  shouldReturnNoData = true;

  const body = await getDashboardOverview(createPrisma(), now);

  assert.equal(body.companies.total, 0);
  assert.equal(body.companies.createdRecently, 0);
  assert.equal(body.users.total, 0);
  assert.equal(body.users.regularUsers, 0);
  assert.ok(body.companies.creationTrend.every((point) => point.count === 0));
  assert.ok(body.users.creationTrend.every((point) => point.count === 0));
  assert.deepEqual(body.companies.recent, []);
  assert.deepEqual(body.users.recent, []);
  assert.deepEqual(body.latestManagementActivities, []);
});

test("dashboard requires authentication and denies Company Admin", async () => {
  const unauthenticated = await getOverview();
  const companyAdmin = await getOverview("company-admin");
  const superAdmin = await getOverview("super-admin");

  assert.equal(unauthenticated.statusCode, 401);
  assert.equal(companyAdmin.statusCode, 403);
  assert.equal(superAdmin.statusCode, 200);
  assert.equal(superAdmin.json().success, true);
  assert.ok(superAdmin.json().data.generatedAt);
});

test("dashboard reports repository failures instead of returning empty data", async () => {
  shouldFailLatestUsers = true;

  const response = await getOverview("super-admin");

  assert.equal(response.statusCode, 500);
  assert.equal(response.json().success, false);
  assert.equal(response.json().code, "INTERNAL_ERROR");
});
