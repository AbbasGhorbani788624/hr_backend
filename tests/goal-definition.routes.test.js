import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import goalDefinitionRoutes from "../src/modules/goal-definitions/goal-definition.routes.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const profileId = "22222222-2222-4222-8222-222222222222";

let app;
let admins;

beforeEach(async () => {
  admins = new Set();
  app = Fastify();
  const prisma = {
    entityProfile: {
      findFirst: async () => ({
        id: profileId,
        companyId,
        status: "DRAFT",
        scope: "COMPANY",
        departmentId: null,
        positionId: null,
        jobId: null,
        employeeId: null,
        sections: [{ sectionType: "PERFORMANCE" }],
      }),
    },
    performanceGoalDefinition: { findMany: async () => [] },
    userCompanyRole: {
      findFirst: async ({ where }) => {
        if (!admins.has(`${where.userId}:${where.companyId}`)) {
          return null;
        }
        if (where.role?.is?.code?.in) {
          return { id: "role", role: { code: "COMPANY_ADMIN" } };
        }
        return { id: "role" };
      },
    },
    userPositionScope: { findFirst: async () => null },
    position: { findFirst: async () => null },
    user: { findUnique: async () => null },
  };
  app.decorate("prisma", prisma);
  app.decorate("authenticate", async (request) => {
    request.auth = { userId: "user-1" };
  });
  await app.register(goalDefinitionRoutes, {
    prefix: "/api/companies/:companyId",
  });
});

afterEach(async () => {
  await app.close();
});

test("goal definition routes require company admin", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/entity-profiles/${profileId}/goal-definitions`,
  });

  assert.equal(response.statusCode, 403);
});

test("company admin can list goal definitions by profile", async () => {
  admins.add(`user-1:${companyId}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/entity-profiles/${profileId}/goal-definitions`,
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().success, true);
});

test("operational performance-goal linking endpoint is absent", async () => {
  const response = await app.inject({
    method: "PATCH",
    url: `/api/companies/${companyId}/performance-goals/${profileId}`,
    payload: { goalDefinitionId: null },
  });

  assert.equal(response.statusCode, 404);
});