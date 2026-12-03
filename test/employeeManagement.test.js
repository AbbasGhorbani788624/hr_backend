import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import employeeRoutes from "../src/modules/employee/employee.route.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const employeeId = "22222222-2222-4222-8222-222222222222";
const otherEmployeeId = "33333333-3333-4333-8333-333333333333";
const userId = "44444444-4444-4444-8444-444444444444";

function createStore({
  isCompanyAdmin = true,
  employee = {
    id: employeeId,
    employeeCode: "E-01",
    employmentStatus: "ACTIVE",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    person: {
      firstName: "Ali",
      lastName: "Test",
      phone: "09120000000",
      user: {
        id: userId,
        username: "ali.test",
        email: "ali@example.test",
        isActive: true,
        lastLoginAt: null,
      },
    },
  },
} = {}) {
  const calls = {
    employeeFindMany: [],
    employeeFindFirst: [],
    userUpdate: [],
    sessionUpdateMany: [],
    auditCreate: [],
  };
  const prisma = {
    userCompanyRole: {
      findFirst: async ({ where }) => {
        if (!isCompanyAdmin || where.companyId !== companyId) {
          return null;
        }
        if (where.role?.is?.code === "COMPANY_ADMIN") {
          return { id: "company-admin-role" };
        }
        if (where.userId && where.companyId) {
          return { id: "tenant-role" };
        }
        return null;
      },
      findMany: async () => [],
    },
    userPositionScope: {
      findFirst: async () => null,
      findMany: async () => [],
    },
    rolePermission: {
      findFirst: async () => null,
    },
    employee: {
      findMany: async (args) => {
        calls.employeeFindMany.push(args);
        return employee ? [employee] : [];
      },
      count: async () => (employee ? 1 : 0),
      findFirst: async (args) => {
        calls.employeeFindFirst.push(args);
        return args.where.companyId === companyId &&
          args.where.id === employeeId &&
          employee
          ? {
              id: employee.id,
              person: {
                user: {
                  id: userId,
                  username: "ali.test",
                  email: "ali@example.test",
                },
              },
            }
          : null;
      },
    },
    user: {
      update: async (args) => {
        calls.userUpdate.push(args);
        return {
          id: userId,
          username: args.data.username,
          email: "ali@example.test",
        };
      },
    },
    userSession: {
      updateMany: async (args) => {
        calls.sessionUpdateMany.push(args);
        return { count: 2 };
      },
    },
    auditLog: {
      create: async (args) => {
        calls.auditCreate.push(args);
        return {};
      },
    },
  };
  prisma.$transaction = async (callback) => callback(prisma);

  return { prisma, calls };
}

async function createApp(options) {
  const store = createStore(options);
  const app = Fastify();
  app.decorateRequest("auth", null);
  app.decorate("authenticate", async (request) => {
    request.auth = { userId: "company-admin-user" };
  });
  app.decorate("prisma", store.prisma);
  await app.register(employeeRoutes, {
    prefix: "/api/companies/:companyId/employees",
  });
  return { app, ...store };
}

test("GET returns paginated employees only within the administered company", async (t) => {
  const { app, calls } = await createApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/employees?page=2&limit=5&search=Ali`,
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data[0].user.username, "ali.test");
  assert.deepEqual(response.json().pagination, {
    page: 2,
    limit: 5,
    total: 1,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: true,
  });
  assert.equal(calls.employeeFindMany[0].where.companyId, companyId);
  assert.equal(calls.employeeFindMany[0].skip, 5);
  assert.equal(calls.employeeFindMany[0].take, 5);
  assert.ok(calls.employeeFindMany[0].where.OR);
});

test("GET denies a user who is not a company administrator", async (t) => {
  const { app, calls } = await createApp({ isCompanyAdmin: false });
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/employees`,
  });

  assert.equal(response.statusCode, 403);
  assert.equal(calls.employeeFindMany.length, 0);
});

test("credential updates cannot target an employee outside the company", async (t) => {
  const { app, calls } = await createApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: "PATCH",
    url: `/api/companies/${companyId}/employees/${otherEmployeeId}/username`,
    payload: { username: "other.user" },
  });

  assert.equal(response.statusCode, 404);
  assert.equal(calls.employeeFindFirst[0].where.companyId, companyId);
  assert.equal(calls.employeeFindFirst[0].where.id, otherEmployeeId);
  assert.equal(calls.userUpdate.length, 0);
});

test("password changes revoke sessions and never return the password hash", async (t) => {
  const { app, calls } = await createApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: "PATCH",
    url: `/api/companies/${companyId}/employees/${employeeId}/password`,
    payload: { password: "new-password-123" },
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().data, {
    id: userId,
    username: "ali.test",
    email: "ali@example.test",
  });
  assert.equal(calls.userUpdate.length, 1);
  assert.ok(calls.userUpdate[0].data.passwordHash);
  assert.equal(calls.sessionUpdateMany[0].where.userId, userId);
  assert.equal(calls.sessionUpdateMany[0].where.revokedAt, null);
  assert.equal(calls.auditCreate[0].data.action, "EMPLOYEE_PASSWORD_UPDATED");
});
