import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import companyProfileRoutes from "../src/modules/company-profile/companyProfile.route.js";

const companyA = "11111111-1111-4111-8111-111111111111";
const companyB = "22222222-2222-4222-8222-222222222222";

const makeCompany = (id, name) => ({
  id,
  name,
  region: "IRAN",
  industry: "Technology",
  subIndustry: null,
  industryStrategicGoals: null,
  industryMission: null,
  industryKpi: null,
  country: null,
  province: null,
  strategicGoals: null,
  mission: null,
  vision: null,
  kpi: null,
  description: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
});

let app;
let companies;
let assignments;

const createPrismaMock = () => ({
  userCompanyRole: {
    findMany: async ({ where }) => {
      if (where?.role?.is?.code === "COMPANY_ADMIN") {
        return assignments
          .filter(
            (assignment) =>
              assignment.userId === where.userId &&
              assignment.companyId !== null &&
              assignment.roleCode === where.role.is.code,
          )
          .map(({ companyId }) => ({ companyId }));
      }
      return assignments
        .filter(
          (assignment) =>
            assignment.userId === where.userId && assignment.companyId !== null,
        )
        .map(({ companyId }) => ({ companyId }));
    },
    findFirst: async ({ where }) =>
      assignments.some(
        (assignment) =>
          assignment.userId === where.userId &&
          assignment.companyId === where.companyId &&
          assignment.roleCode === where.role.is.code,
      )
        ? { id: "role-assignment" }
        : null,
  },
  userPositionScope: {
    findMany: async () => [],
    findFirst: async () => null,
  },
  rolePermission: {
    findFirst: async () => null,
  },
  company: {
    findUnique: async ({ where, select }) => {
      const company = companies.get(where.id);
      if (!company) return null;
      return Object.fromEntries(
        Object.keys(select).map((field) => [field, company[field]]),
      );
    },
    update: async ({ where, data, select }) => {
      const company = companies.get(where.id);
      if (!company) {
        throw Object.assign(new Error("not found"), { code: "P2025" });
      }
      Object.assign(company, data);
      return Object.fromEntries(
        Object.keys(select).map((field) => [field, company[field]]),
      );
    },
  },
  $transaction: async (callback) => callback(app.prisma),
});

beforeEach(async () => {
  companies = new Map([
    [companyA, makeCompany(companyA, "شرکت الف")],
    [companyB, makeCompany(companyB, "شرکت ب")],
  ]);
  assignments = [
    { userId: "admin-a", companyId: companyA, roleCode: "COMPANY_ADMIN" },
    { userId: "admin-b", companyId: companyB, roleCode: "COMPANY_ADMIN" },
    { userId: "hr", companyId: companyA, roleCode: "HR_MANAGER_CUSTOM" },
    { userId: "employee", companyId: companyA, roleCode: "EMPLOYEE" },
  ];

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
  await app.register(companyProfileRoutes, { prefix: "/api/company" });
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

test("company admins can only read and patch their own profile", async () => {
  const ownProfile = await requestAs("admin-a", "GET", "/api/company/profile");
  assert.equal(ownProfile.statusCode, 200);
  assert.equal(ownProfile.json().data.name, "شرکت الف");
  assert.deepEqual(Object.keys(ownProfile.json().data).sort(), [
    "description",
    "industry",
    "industryKpi",
    "industryMission",
    "industryStrategicGoals",
    "kpi",
    "mission",
    "name",
    "region",
    "strategicGoals",
    "subIndustry",
    "vision",
  ]);

  const changed = await requestAs("admin-a", "PATCH", "/api/company/profile", {
    mission: "مأموریت جدید",
    industryKpi: null,
  });
  assert.equal(changed.statusCode, 200);
  assert.equal(changed.json().data.mission, "مأموریت جدید");
  assert.equal(changed.json().data.industryKpi, null);
  assert.equal(companies.get(companyA).industry, "Technology");
  assert.equal(companies.get(companyB).name, "شرکت ب");

  const foreignProfile = await requestAs("admin-b", "GET", "/api/company/profile");
  assert.equal(foreignProfile.statusCode, 200);
  assert.equal(foreignProfile.json().data.name, "شرکت ب");
});

test("authentication and the company-admin role protect both endpoints", async () => {
  for (const method of ["GET", "PATCH"]) {
    const unauthenticated = await requestAs(
      null,
      method,
      "/api/company/profile",
      method === "PATCH" ? { name: "نام جدید" } : undefined,
    );
    assert.equal(unauthenticated.statusCode, 401);

    for (const userId of ["hr", "employee"]) {
      const forbidden = await requestAs(
        userId,
        method,
        "/api/company/profile",
        method === "PATCH" ? { name: "نام جدید" } : undefined,
      );
      assert.equal(forbidden.statusCode, 403);
    }
  }
});

test("patch rejects identity and system fields, invalid values, and foreign selectors", async () => {
  const originalName = companies.get(companyA).name;

  for (const payload of [
    { companyId: companyB, name: "شرکت دستکاری‌شده" },
    { id: companyB },
    { createdAt: "2020-01-01T00:00:00.000Z" },
    { status: "INACTIVE" },
    { region: "UNKNOWN" },
    { name: "   " },
    {},
  ]) {
    const response = await requestAs(
      "admin-a",
      "PATCH",
      "/api/company/profile",
      payload,
    );
    assert.equal(response.statusCode, 400, JSON.stringify(payload));
    assert.equal(companies.get(companyA).name, originalName);
    assert.equal(companies.get(companyB).name, "شرکت ب");
  }

  const querySelector = await requestAs(
    "admin-a",
    "GET",
    `/api/company/profile?companyId=${companyB}`,
  );
  assert.equal(querySelector.statusCode, 400);

  const invalidRegion = await requestAs("admin-a", "PATCH", "/api/company/profile", {
    region: "MARS",
  });
  assert.equal(invalidRegion.statusCode, 400);
});

test("patch changes only supplied fields and country and province are not required", async () => {
  const response = await requestAs("admin-a", "PATCH", "/api/company/profile", {
    description: "توضیحات",
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.description, "توضیحات");
  assert.equal(response.json().data.mission, null);
  assert.equal(companies.get(companyA).country, null);
  assert.equal(companies.get(companyA).province, null);
});

test("missing and ambiguous company contexts return explicit errors", async () => {
  const missingCompanyId = "33333333-3333-4333-8333-333333333333";
  assignments.push({
    userId: "admin-missing",
    companyId: missingCompanyId,
    roleCode: "COMPANY_ADMIN",
  });
  assignments.push({
    userId: "admin-multiple",
    companyId: companyA,
    roleCode: "COMPANY_ADMIN",
  });
  assignments.push({
    userId: "admin-multiple",
    companyId: companyB,
    roleCode: "COMPANY_ADMIN",
  });

  const missing = await requestAs("admin-missing", "GET", "/api/company/profile");
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().code, "COMPANY_NOT_FOUND");

  const ambiguous = await requestAs(
    "admin-multiple",
    "GET",
    "/api/company/profile",
  );
  assert.equal(ambiguous.statusCode, 409);
  assert.equal(ambiguous.json().code, "COMPANY_CONTEXT_AMBIGUOUS");
});
