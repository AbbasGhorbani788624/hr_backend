import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import authPlugin from "../src/plugins/auth.js";
import jwtPlugin from "../src/plugins/jwt.js";
import requireEvaluationTenantGate from "../src/middleware/evaluationTenantGate.js";

const COMPANY_A = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SESSION_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

let app;
let sessions;

beforeEach(async () => {
  process.env.ACCESS_TOKEN_SECRET_KEY =
    process.env.ACCESS_TOKEN_SECRET_KEY ?? "test-access-token-secret-key-32chars";

  sessions = new Map();
  app = Fastify();
  await app.register(jwtPlugin);
  await app.register(authPlugin);

  app.decorate("prisma", {
    userCompanyRole: {
      findFirst: async ({ where }) =>
        where.userId === USER_ID && where.companyId === COMPANY_A
          ? { id: "ucr-1" }
          : null,
    },
    userPositionScope: { findFirst: async () => null },
  });

  const tenantAuth = [app.authenticate, requireEvaluationTenantGate];
  app.get(
    "/api/companies/:companyId/evaluation-protected",
    { preHandler: tenantAuth },
    async () => ({ success: true }),
  );

  await app.ready();
});

afterEach(async () => {
  await app?.close();
});

const signAccessToken = (payload) => app.jwt.sign(payload);

const registerSession = (overrides = {}) => {
  const record = {
    id: SESSION_ID,
    userId: USER_ID,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 60_000),
    user: { isActive: true },
    ...overrides,
  };
  sessions.set(`${SESSION_ID}:${USER_ID}`, record);
  app.prisma.userSession = {
    findFirst: async ({ where }) => {
      const key = `${where.id}:${where.userId}`;
      const session = sessions.get(key);
      if (!session) {
        return null;
      }
      if (session.revokedAt) {
        return null;
      }
      if (session.expiresAt <= new Date()) {
        return null;
      }
      if (!session.user?.isActive) {
        return null;
      }
      return { id: session.id, userId: session.userId };
    },
  };
  return record;
};

test("missing bearer token returns 401", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-protected`,
  });
  assert.equal(response.statusCode, 401);
});

test("invalid jwt returns 401", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-protected`,
    headers: { authorization: "Bearer not-a-valid-token" },
  });
  assert.equal(response.statusCode, 401);
});

test("revoked session returns 401", async () => {
  registerSession({ revokedAt: new Date() });
  const token = signAccessToken({ sub: USER_ID, sessionId: SESSION_ID });
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-protected`,
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(response.statusCode, 401);
});

test("expired session returns 401", async () => {
  registerSession({ expiresAt: new Date(Date.now() - 1_000) });
  const token = signAccessToken({ sub: USER_ID, sessionId: SESSION_ID });
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-protected`,
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(response.statusCode, 401);
});

test("inactive user returns 401", async () => {
  registerSession({ user: { isActive: false } });
  const token = signAccessToken({ sub: USER_ID, sessionId: SESSION_ID });
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-protected`,
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(response.statusCode, 401);
});

test("valid session passes authentication and tenant gate", async () => {
  registerSession();
  const token = signAccessToken({ sub: USER_ID, sessionId: SESSION_ID });
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${COMPANY_A}/evaluation-protected`,
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(response.statusCode, 200);
});