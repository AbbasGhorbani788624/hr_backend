import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import positionJobRequirementRoutes from "../src/modules/position-job-requirements/position-job-requirement.routes.js";
import employeeAssignmentAdminRoutes from "../src/modules/employee-assignments/employee-assignment.admin.routes.js";
import evaluationRoutes from "../src/modules/evaluations/evaluation.routes.js";
import { createMatrixE2eWorld } from "./helpers/matrix-e2e-world.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const otherCompanyId = "22222222-2222-4222-8222-222222222222";
const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const employeeId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const evaluatorId = "99999999-9999-4999-8999-999999999999";
const positionId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const jobId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

let app;
let ctx;

const prefix = `/api/companies/${companyId}`;
const auth = { userId };

beforeEach(async () => {
  ctx = createMatrixE2eWorld({
    companyId,
    otherCompanyId,
    userId,
    employeeId,
    evaluatorId,
    positionId,
    jobId,
  });
  ctx.tenantMembers.add(`${userId}:${companyId}`);
  ctx.companyAdmins.add(`${userId}:${companyId}`);
  ctx.allowAllHrPermissions();

  app = Fastify();
  app.decorate("prisma", ctx.prisma);
  app.decorate("authenticate", async (request) => {
    request.auth = auth;
  });
  app.setErrorHandler((error, _request, reply) => {
    if (error.statusCode) {
      return reply.code(error.statusCode).send({
        success: false,
        message: error.message,
        code: error.code,
      });
    }
    throw error;
  });

  await app.register(
    async (scoped) => {
      await scoped.register(positionJobRequirementRoutes);
      await scoped.register(employeeAssignmentAdminRoutes);
      await scoped.register(evaluationRoutes);
    },
    { prefix: `/api/companies/:companyId` },
  );
});

afterEach(async () => {
  await app.close();
});

test("matrix admin chain: P-J link → assignments → cycle → eval assignment", async () => {
  const linkRes = await app.inject({
    method: "POST",
    url: `${prefix}/position-job-requirements`,
    payload: { positionId, jobId, isPrimary: true },
  });
  assert.equal(linkRes.statusCode, 201);

  const posRes = await app.inject({
    method: "POST",
    url: `${prefix}/employees/${employeeId}/position-assignments`,
    payload: {
      positionId,
      startDate: "2024-01-01",
      isPrimary: true,
    },
  });
  assert.equal(posRes.statusCode, 201);

  const jobRes = await app.inject({
    method: "POST",
    url: `${prefix}/employees/${employeeId}/job-assignments`,
    payload: {
      jobId,
      startDate: "2024-01-01",
      isPrimary: true,
    },
  });
  assert.equal(jobRes.statusCode, 201);

  const cycleRes = await app.inject({
    method: "POST",
    url: `${prefix}/evaluation-cycles`,
    payload: {
      name: "FY2024",
      evaluationCategory: "PERFORMANCE",
      periodType: "ANNUAL",
      startDate: "2024-01-01",
      endDate: "2024-12-31",
    },
  });
  assert.equal(cycleRes.statusCode, 201);
  const cycleId = cycleRes.json().data.id;

  const listRes = await app.inject({
    method: "GET",
    url: `${prefix}/evaluation-cycles`,
  });
  assert.equal(listRes.statusCode, 200);
  assert.ok(listRes.json().data.length >= 1);

  const assignRes = await app.inject({
    method: "POST",
    url: `${prefix}/evaluation-cycles/${cycleId}/assignments`,
    payload: {
      evaluatorEmployeeId: evaluatorId,
      evaluateeEmployeeId: employeeId,
      evaluationDirection: "TOP_DOWN",
    },
  });
  assert.equal(assignRes.statusCode, 201);

  assert.equal(ctx.world.links.length, 1);
  assert.equal(ctx.world.positionAssignments.length, 1);
  assert.equal(ctx.world.jobAssignments.length, 1);
  assert.equal(ctx.world.cycles.length, 1);
  assert.equal(ctx.world.evalAssignments.length, 1);
});

test("custom role without grants gets 403 on matrix write steps", async () => {
  ctx.companyAdmins.clear();
  ctx.revokeAll();
  ctx.tenantMembers.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "POST",
    url: `${prefix}/position-job-requirements`,
    payload: { positionId, jobId },
  });
  assert.equal(response.statusCode, 403);
});

test("cross-company cycle list is forbidden", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${otherCompanyId}/evaluation-cycles`,
  });
  assert.equal(response.statusCode, 403);
});

test("cancel evaluation cycle preserves rows and records audit", async () => {
  const cycleRes = await app.inject({
    method: "POST",
    url: `${prefix}/evaluation-cycles`,
    payload: {
      name: "ToCancel",
      evaluationCategory: "PERFORMANCE",
      periodType: "ANNUAL",
      startDate: "2024-01-01",
      endDate: "2024-12-31",
    },
  });
  const cycleId = cycleRes.json().data.id;

  await app.inject({
    method: "POST",
    url: `${prefix}/evaluation-cycles/${cycleId}/assignments`,
    payload: {
      evaluatorEmployeeId: evaluatorId,
      evaluateeEmployeeId: employeeId,
      evaluationDirection: "SELF",
    },
  });

  const cancelRes = await app.inject({
    method: "POST",
    url: `${prefix}/evaluation-cycles/${cycleId}/cancel`,
    payload: { reason: "matrix test" },
  });
  assert.equal(cancelRes.statusCode, 200);
  assert.equal(cancelRes.json().data.status, "CANCELLED");
  assert.ok(
    ctx.world.audits.some((row) => row.action === "EVALUATION_CYCLE_CANCELLED"),
  );
  assert.equal(ctx.world.cycles[0].status, "CANCELLED");
});

test("end admin position assignment keeps historical row", async () => {
  const createRes = await app.inject({
    method: "POST",
    url: `${prefix}/employees/${employeeId}/position-assignments`,
    payload: { positionId, startDate: "2023-01-01", isPrimary: false },
  });
  const assignmentId = createRes.json().data.id;

  const endRes = await app.inject({
    method: "POST",
    url: `${prefix}/employees/${employeeId}/position-assignments/${assignmentId}/end`,
    payload: { endDate: "2023-12-31" },
  });
  assert.equal(endRes.statusCode, 200);
  assert.equal(endRes.json().data.status, "ENDED");
  assert.equal(ctx.world.positionAssignments.length, 1);
});