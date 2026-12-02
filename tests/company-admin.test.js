import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import { assertCompanyAdmin } from "../src/middleware/companyAdmin.js";
import companyRoutes from "../src/modules/company/company.route.js";

const companyId = "11111111-1111-4111-8111-111111111111";

let app;
let company;
let createdAssignments;
let auditEntries;
let lastListArgs;

const makeCompany = (overrides = {}) => ({
  id: companyId,
  name: "شرکت نمونه",
  isActive: true,
  region: "IRAN",
  industry: "Technology",
  subIndustry: null,
  country: null,
  province: null,
  industryStrategicGoals: null,
  industryMission: null,
  industryKpi: null,
  strategicGoals: null,
  mission: null,
  vision: null,
  kpi: null,
  description: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  ...overrides,
});

const createPrismaMock = () => {
  const prisma = {
    userCompanyRole: {
      findFirst: async ({ where }) =>
        where.userId === "super-admin" &&
        where.role.is.code === "SUPER_ADMIN"
          ? { id: "super-admin-assignment" }
          : null,
      create: async ({ data }) => {
        createdAssignments.push(data);
        return data;
      },
    },
    company: {
      findMany: async (args) => {
        lastListArgs = args;
        return [company];
      },
      count: async () => 1,
      findUnique: async ({ where }) =>
        where.id === companyId ? { ...company } : null,
      create: async ({ data, select }) => {
        company = makeCompany(data);
        return Object.fromEntries(
          Object.keys(select).map((field) => [field, company[field]]),
        );
      },
      update: async ({ data, select }) => {
        company = { ...company, ...data, updatedAt: new Date() };
        return Object.fromEntries(
          Object.keys(select).map((field) => [field, company[field]]),
        );
      },
    },
    role: {
      findFirst: async ({ where }) => ({ id: `role-${where.code}` }),
    },
    person: {
      create: async ({ data }) => ({
        id: "person-id",
        firstName: data.firstName,
        lastName: data.lastName,
        phone: data.phone,
      }),
    },
    user: {
      create: async ({ data }) => ({
        id: "user-id",
        username: data.username,
        email: data.email,
      }),
    },
    employee: {
      create: async ({ data }) => ({
        id: "employee-id",
        companyId: data.companyId,
        employmentStatus: "ACTIVE",
      }),
    },
    auditLog: {
      create: async ({ data }) => {
        auditEntries.push(data);
        return data;
      },
    },
  };

  prisma.$transaction = async (callback) => callback(prisma);
  return prisma;
};

beforeEach(async () => {
  company = makeCompany();
  createdAssignments = [];
  auditEntries = [];
  lastListArgs = null;

  app = Fastify();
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
  app.decorate("prisma", createPrismaMock());
  app.setErrorHandler((error, request, reply) =>
    reply.code(error.statusCode ?? 400).send({
      success: false,
      message: error.message,
      code: error.code ?? "VALIDATION_ERROR",
    }),
  );
  await app.register(companyRoutes, { prefix: "/api/admin/companies" });
  await app.ready();
});

afterEach(async () => {
  if (app) await app.close();
});

const requestAs = (userId, method, url, payload) =>
  app.inject({
    method,
    url,
    ...(userId ? { headers: { "x-user": userId } } : {}),
    ...(payload !== undefined ? { payload } : {}),
  });

test("company list requires Super Admin and applies search, status, and pagination", async () => {
  const forbidden = await requestAs(
    "company-admin",
    "GET",
    "/api/admin/companies",
  );
  assert.equal(forbidden.statusCode, 403);

  const response = await requestAs(
    "super-admin",
    "GET",
    "/api/admin/companies?page=2&limit=5&search=Technology&status=ALL",
  );
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().pagination.page, 2);
  assert.equal(response.json().pagination.limit, 5);
  assert.deepEqual(lastListArgs.where, {
    OR: [
      { name: { contains: "Technology", mode: "insensitive" } },
      { industry: { contains: "Technology", mode: "insensitive" } },
      { subIndustry: { contains: "Technology", mode: "insensitive" } },
      { country: { contains: "Technology", mode: "insensitive" } },
      { province: { contains: "Technology", mode: "insensitive" } },
    ],
  });
});

test("Super Admin can update and deactivate a company without deleting its records", async () => {
  const updated = await requestAs(
    "super-admin",
    "PATCH",
    `/api/admin/companies/${companyId}`,
    { name: "شرکت ویرایش‌شده", province: "تهران" },
  );
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.json().data.name, "شرکت ویرایش‌شده");
  assert.equal(updated.json().data.province, "تهران");

  const deactivated = await requestAs(
    "super-admin",
    "DELETE",
    `/api/admin/companies/${companyId}`,
  );
  assert.equal(deactivated.statusCode, 200);
  assert.equal(deactivated.json().data.isActive, false);
  assert.equal(auditEntries.at(-1).action, "COMPANY_DEACTIVATED");

  const reactivated = await requestAs(
    "super-admin",
    "PATCH",
    `/api/admin/companies/${companyId}/status`,
    { isActive: true },
  );
  assert.equal(reactivated.statusCode, 200);
  assert.equal(reactivated.json().data.isActive, true);
});

test("Super Admin can create a company user with a scoped role", async () => {
  const response = await requestAs(
    "super-admin",
    "POST",
    `/api/admin/companies/${companyId}/users`,
    {
      person: {
        firstName: "کاربر",
        lastName: "نمونه",
      },
      user: {
        username: "company.user",
        email: "company.user@example.com",
        password: "safe-password",
      },
      roleCode: "COMPANY_ADMIN",
    },
  );

  assert.equal(response.statusCode, 201);
  assert.equal(response.json().data.roleCode, "COMPANY_ADMIN");
  assert.deepEqual(createdAssignments[0], {
    userId: "user-id",
    companyId,
    roleId: "role-COMPANY_ADMIN",
  });
  assert.equal(auditEntries[0].action, "COMPANY_ADMIN_CREATED");
});

test("company admin checks exclude deactivated companies", async () => {
  let where;
  const prisma = {
    userCompanyRole: {
      findFirst: async (args) => {
        where = args.where;
        return null;
      },
    },
  };

  await assert.rejects(
    assertCompanyAdmin(prisma, "company-admin", companyId),
    { statusCode: 403, code: "FORBIDDEN" },
  );
  assert.equal(where.company.is.isActive, true);
});
