import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import evaluationRoutes from "../src/modules/evaluations/evaluation.routes.js";

const companyId = "11111111-1111-4111-8111-111111111111";

let app;
let tenantUsers;
let companyAdmins;

beforeEach(async () => {
  tenantUsers = new Set();
  companyAdmins = new Set();

  app = Fastify();
  const prisma = {
    evaluationCycle: {
      findFirst: async ({ where }) => ({
        id: where.id,
        companyId: where.companyId,
        status: "DRAFT",
        startDate: new Date("2026-01-01T00:00:00.000Z"),
      }),
    },
    userCompanyRole: {
      findFirst: async ({ where }) => {
        const key = `${where.userId}:${where.companyId}`;
        const wantsCompanyAdmin = where.role?.is?.code === "COMPANY_ADMIN";

        if (wantsCompanyAdmin) {
          return companyAdmins.has(key)
            ? { id: "ucr-admin", role: { code: "COMPANY_ADMIN", companyId: null } }
            : null;
        }

        if (companyAdmins.has(key)) {
          return {
            id: "ucr-admin",
            role: { code: "COMPANY_ADMIN", companyId: null },
          };
        }
        if (tenantUsers.has(key)) {
          return { id: "ucr-member", role: { code: "EMPLOYEE", companyId: null } };
        }
        return null;
      },
    },
    userPositionScope: { findFirst: async () => null },
    rolePermission: { findFirst: async () => null },
  };

  app.decorate("prisma", prisma);
  app.decorate("authenticate", async (request) => {
    request.auth = { userId: request.headers["x-test-user"] ?? "user-1" };
  });

  await app.register(evaluationRoutes, {
    prefix: "/api/companies/:companyId",
  });
});

afterEach(async () => {
  await app.close();
});

test("evaluation health requires tenant access", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation/health`,
    headers: { "x-test-user": "stranger" },
  });

  assert.equal(response.statusCode, 403);
});

test("evaluation health requires company admin", async () => {
  tenantUsers.add(`employee:${companyId}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation/health`,
    headers: { "x-test-user": "employee" },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "FORBIDDEN");
});

test("company admin can call evaluation health", async () => {
  companyAdmins.add(`admin:${companyId}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation/health`,
    headers: { "x-test-user": "admin" },
  });

  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.success, true);
  assert.equal(body.data.implementationPhase, 9);
  assert.equal(body.data.module, "evaluation-360");
});

test("participant sync rejects the removed all-employees option", async () => {
  companyAdmins.add(`admin:${companyId}`);

  const response = await app.inject({
    method: "POST",
    url: `/api/companies/${companyId}/evaluation-cycles/22222222-2222-4222-8222-222222222222/participants`,
    headers: { "x-test-user": "admin" },
    payload: { allEligible: true },
  });

  assert.equal(response.statusCode, 422);
  assert.equal(response.json().code, "ALL_EMPLOYEES_NOT_SUPPORTED");
});

test("participant sync requires explicit reviewed assignment pairs", async () => {
  companyAdmins.add(`admin:${companyId}`);

  const response = await app.inject({
    method: "POST",
    url: `/api/companies/${companyId}/evaluation-cycles/22222222-2222-4222-8222-222222222222/participants`,
    headers: { "x-test-user": "admin" },
    payload: { relationship: "TOP_DOWN" },
  });

  assert.equal(response.statusCode, 422);
  assert.equal(response.json().code, "ASSIGNMENTS_REQUIRED");
});

test("participant preview rejects an empty target scope without persisting", async () => {
  companyAdmins.add(`admin:${companyId}`);

  const response = await app.inject({
    method: "POST",
    url: `/api/companies/${companyId}/evaluation-cycles/22222222-2222-4222-8222-222222222222/participants/preview`,
    headers: { "x-test-user": "admin" },
    payload: { relationship: "TOP_DOWN" },
  });

  assert.equal(response.statusCode, 422);
  assert.equal(response.json().code, "PARTICIPANTS_REQUIRED");
});