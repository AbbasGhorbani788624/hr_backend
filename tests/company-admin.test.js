import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import { assertCompanyAdmin } from "../src/middleware/companyAdmin.js";
import superAdminRoutes from "../src/modules/super-admin/super-admin.routes.js";

const companyId = "11111111-1111-4111-8111-111111111111";

let app;
let company;
let createdAssignments;
let auditEntries;
let lastListArgs;
let duplicateCompanyName;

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
  userCompanyRoles: [
    {
      user: {
        id: "company-admin-user",
        username: "admin.user",
        email: "admin@example.com",
        isActive: true,
        person: { firstName: "مدیر", lastName: "شرکت" },
      },
    },
  ],
  _count: { employees: 3 },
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
      findFirst: async ({ where }) =>
        duplicateCompanyName && where.name?.equals
          ? { id: "existing-company" }
          : null,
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
      findMany: async () => [],
      count: async () => auditEntries.length,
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
  duplicateCompanyName = false;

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
  await app.register(superAdminRoutes);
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
  const forbiddenHistory = await requestAs(
    "company-admin",
    "GET",
    `/api/admin/companies/${companyId}/audit-logs`,
  );
  assert.equal(forbiddenHistory.statusCode, 403);

  const response = await requestAs(
    "super-admin",
    "GET",
    "/api/admin/companies?page=2&limit=5&search=Technology&status=ALL&sortBy=name&sortOrder=asc",
  );
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().pagination.page, 2);
  assert.equal(response.json().pagination.limit, 5);
  assert.equal(lastListArgs.where.OR[0].name.contains, "Technology");
  assert.equal(
    lastListArgs.where.OR.some((filter) => filter.userCompanyRoles),
    true,
  );
  assert.deepEqual(lastListArgs.orderBy, [
    { name: "asc" },
    { id: "asc" },
  ]);
  assert.equal(response.json().data[0].primaryAdmin.username, "admin.user");
  assert.equal(response.json().data[0].userCount, 3);
});

test("Super Admin can create a company without an initial admin", async () => {
  const response = await requestAs("super-admin", "POST", "/api/admin/companies", {
    company: {
      name: "شرکت بدون ادمین",
      industry: "Technology",
    },
  });

  assert.equal(response.statusCode, 201);
  assert.equal(response.json().data.name, "شرکت بدون ادمین");
  assert.equal(auditEntries.at(-1).action, "COMPANY_CREATED");
  assert.equal(auditEntries.at(-1).newValues.adminUserId, null);
});

test("company and initial Company Admin are created together", async () => {
  const response = await requestAs("super-admin", "POST", "/api/admin/companies", {
    company: {
      name: "شرکت با ادمین",
      industry: "Technology",
    },
    admin: {
      firstName: "مدیر",
      lastName: "اولیه",
      username: "initial.admin",
      email: "initial.admin@example.com",
      password: "safe-password",
    },
  });

  assert.equal(response.statusCode, 201);
  assert.equal(createdAssignments.length, 1);
  assert.deepEqual(createdAssignments[0], {
    userId: "user-id",
    companyId,
    roleId: "role-COMPANY_ADMIN",
  });
  const companyEvent = auditEntries.find(
    (event) => event.action === "COMPANY_CREATED",
  );
  const adminEvent = auditEntries.find(
    (event) => event.action === "COMPANY_ADMIN_CREATED",
  );
  assert.equal(companyEvent.newValues.adminUserId, "user-id");
  assert.equal(companyEvent.actorRole, "SUPER_ADMIN");
  assert.equal(adminEvent.entityId, "user-id");
  assert.equal(adminEvent.outcome, "SUCCESS");
});

test("company creation rejects duplicate names and audits the failed attempt", async () => {
  duplicateCompanyName = true;
  const response = await requestAs("super-admin", "POST", "/api/admin/companies", {
    company: {
      name: "شرکت نمونه",
      industry: "Technology",
    },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(response.json().code, "COMPANY_ALREADY_EXISTS");
  assert.equal(auditEntries.at(-1).action, "COMPANY_CREATE_FAILED");
  assert.equal(auditEntries.at(-1).outcome, "FAILURE");
  assert.equal(auditEntries.at(-1).actorRole, "SUPER_ADMIN");
  assert.equal(auditEntries.at(-1).errorCode, "COMPANY_ALREADY_EXISTS");
});

test("company detail and company-specific management history are available", async () => {
  const detail = await requestAs(
    "super-admin",
    "GET",
    `/api/admin/companies/${companyId}`,
  );
  assert.equal(detail.statusCode, 200);
  assert.equal(detail.json().data.userCount, 3);
  assert.equal(detail.json().data.primaryAdmin.email, "admin@example.com");

  const history = await requestAs(
    "super-admin",
    "GET",
    `/api/admin/companies/${companyId}/audit-logs?page=1&limit=5`,
  );
  assert.equal(history.statusCode, 200);
  assert.deepEqual(history.json().data, []);
});

test("failed company status changes are audited without deleting company data", async () => {
  const missingCompanyId = "22222222-2222-4222-8222-222222222222";
  const response = await requestAs(
    "super-admin",
    "PATCH",
    `/api/admin/companies/${missingCompanyId}/status`,
    { isActive: false },
  );

  assert.equal(response.statusCode, 404);
  assert.equal(auditEntries.at(-1).action, "COMPANY_DEACTIVATION_FAILED");
  assert.equal(auditEntries.at(-1).entityId, missingCompanyId);
  assert.equal(company.isActive, true);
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
  assert.equal(auditEntries.at(-1).action, "COMPANY_UPDATED");

  const deactivated = await requestAs(
    "super-admin",
    "DELETE",
    `/api/admin/companies/${companyId}`,
  );
  assert.equal(deactivated.statusCode, 200);
  assert.equal(deactivated.json().data.isActive, false);
  assert.equal(company.name, "شرکت ویرایش‌شده");
  assert.equal(company.isActive, false);
  assert.equal(auditEntries.at(-1).action, "COMPANY_DEACTIVATED");
  const retained = await requestAs(
    "super-admin",
    "GET",
    `/api/admin/companies/${companyId}`,
  );
  assert.equal(retained.statusCode, 200);
  assert.equal(retained.json().data.name, "شرکت ویرایش‌شده");
  assert.equal(retained.json().data.isActive, false);

  const reactivated = await requestAs(
    "super-admin",
    "PATCH",
    `/api/admin/companies/${companyId}/status`,
    { isActive: true },
  );
  assert.equal(reactivated.statusCode, 200);
  assert.equal(reactivated.json().data.isActive, true);
  assert.equal(auditEntries.at(-1).action, "COMPANY_REACTIVATED");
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
  const activeCompanyId = "33333333-3333-4333-8333-333333333333";
  let where;
  const prisma = {
    userCompanyRole: {
      findFirst: async (args) => {
        where = args.where;
        return args.where.companyId === activeCompanyId
          ? { id: "active-company-assignment" }
          : null;
      },
    },
  };

  await assertCompanyAdmin(prisma, "company-admin", activeCompanyId);
  await assert.rejects(
    assertCompanyAdmin(prisma, "company-admin", companyId),
    { statusCode: 403, code: "FORBIDDEN" },
  );
  assert.equal(where.company.is.isActive, true);
});
