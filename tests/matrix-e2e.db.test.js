import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  applyGoalAlignmentConstraints,
  ensureJwtSecrets,
  ensureSuperAdminSeedVars,
  injectWithCookies,
  login,
  parseData,
  skipWithoutDatabase,
  uniqueRunTag,
} from "./helpers/matrix-db-harness.js";

/** @type {import('fastify').FastifyInstance | undefined} */
let app;

/** @type {import('@prisma/client').PrismaClient | undefined} */
let prisma;

/** @type {Record<string, unknown>} */
const ctx = {};

const api = (cookies, method, url, payload) =>
  injectWithCookies(app, cookies, {
    method,
    url,
    payload,
  });

const assertOk = (response, label) => {
  assert.ok(
    response.statusCode >= 200 && response.statusCode < 300,
    `${label}: HTTP ${response.statusCode} — ${response.payload}`,
  );
};

const trySuperAdminLogin = async (t) => {
  try {
    return await login(
      app,
      process.env.SUPER_ADMIN_USERNAME,
      process.env.SUPER_ADMIN_PASSWORD,
    );
  } catch {
    t.skip(
      "Super admin login failed — run node seed.js with matching SUPER_ADMIN_* env",
    );
    return null;
  }
};

before(async (t) => {
  if (skipWithoutDatabase(t)) {
    return;
  }
  ensureJwtSecrets();
  if (!ensureSuperAdminSeedVars(t)) {
    return;
  }
  await applyGoalAlignmentConstraints();
  const appModule = await import("../src/app.js");
  app = appModule.default;
  const { PrismaClient } = await import("@prisma/client");
  prisma = new PrismaClient();
});

after(async () => {
  await prisma?.$disconnect();
});

test("PostgreSQL goal alignment infrastructure is present", async (t) => {
  if (skipWithoutDatabase(t)) {
    return;
  }
  const rows = await prisma.$queryRaw`
    SELECT 1 AS ok FROM pg_trigger WHERE tgname = 'goal_alignments_prevent_cycle'
  `;
  assert.equal(Array.isArray(rows) && rows.length > 0, true);
});

test("Phase 8.3.1 — full five-level matrix via HTTP + Prisma", async (t) => {
  if (skipWithoutDatabase(t)) {
    return;
  }
  if (!ensureSuperAdminSeedVars(t)) {
    return;
  }

  const tag = uniqueRunTag();
  const asOfDate = "2024-06-15";
  const superLogin = await trySuperAdminLogin(t);
  if (!superLogin) {
    return;
  }

  const adminPassword = "Passw0rd!";
  const adminUsername = `m8_${tag}`;
  const createCompanyRes = await injectWithCookies(app, superLogin.cookies, {
    method: "POST",
    url: "/api/admin/companies",
    payload: {
      company: {
        name: `Matrix E2E ${tag}`,
        industry: "Technology",
        region: "IRAN",
      },
      admin: {
        firstName: "Matrix",
        lastName: "Admin",
        username: adminUsername,
        email: `${adminUsername}@example.com`,
        password: adminPassword,
      },
    },
  });
  assert.equal(createCompanyRes.statusCode, 201);
  const company = createCompanyRes.json().data;
  const companyId = company.id;
  ctx.companyId = companyId;

  const adminLogin = await login(app, adminUsername, adminPassword);
  const cookies = adminLogin.cookies;
  const prefix = `/api/companies/${companyId}`;

  const adminEmployee = await prisma.employee.findFirst({
    where: {
      companyId,
      person: { user: { username: adminUsername } },
    },
    select: { id: true },
  });
  assert.ok(adminEmployee?.id, "company admin employee missing");
  ctx.employeeId = adminEmployee.id;

  const deptRes = await api(cookies, "POST", `${prefix}/departments`, {
    name: `Dept ${tag}`,
    status: "ACTIVE",
  });
  assertOk(deptRes, "department");
  const departmentId = parseData(deptRes).id;
  ctx.departmentId = departmentId;

  const posRes = await api(cookies, "POST", "/api/company/positions", {
    title: `Position ${tag}`,
    departmentId,
    positionCode: `POS-${tag}`,
    status: "ACTIVE",
  });
  assertOk(posRes, "position");
  const positionId = parseData(posRes).id;

  const jobRes = await api(cookies, "POST", "/api/company/jobs", {
    title: `Job ${tag}`,
    jobCode: `JOB-${tag}`,
    status: "ACTIVE",
  });
  assertOk(jobRes, "job");
  const jobId = parseData(jobRes).id;

  const linkRes = await api(cookies, "POST", `${prefix}/position-job-requirements`, {
    positionId,
    jobId,
    isPrimary: true,
    validFrom: "2020-01-01",
  });
  assert.equal(linkRes.statusCode, 201, linkRes.payload);

  const posAssignRes = await api(
    cookies,
    "POST",
    `${prefix}/employees/${adminEmployee.id}/position-assignments`,
    {
      positionId,
      startDate: "2024-01-01",
      isPrimary: true,
      workDepartmentId: departmentId,
    },
  );
  assert.equal(posAssignRes.statusCode, 201, posAssignRes.payload);
  const positionAssignmentId = parseData(posAssignRes).id;

  const jobAssignRes = await api(
    cookies,
    "POST",
    `${prefix}/employees/${adminEmployee.id}/job-assignments`,
    {
      jobId,
      startDate: "2024-01-01",
      isPrimary: true,
      status: "ACTIVE",
    },
  );
  assert.equal(jobAssignRes.statusCode, 201, jobAssignRes.payload);

  const compRes = await api(cookies, "POST", `${prefix}/competencies`, {
    name: `Core skill ${tag}`,
    status: "ACTIVE",
  });
  assertOk(compRes, "competency");
  const competencyId = parseData(compRes).id;

  const levelRes = await api(
    cookies,
    "POST",
    `/api/company/competencies/${competencyId}/levels`,
    { level: 1, title: "L1" },
  );
  assertOk(levelRes, "competency level");
  const levelId = parseData(levelRes).id;

  const profiles = {};
  const profileScopes = [
    { scope: "COMPANY", body: { scope: "COMPANY" } },
    { scope: "DEPARTMENT", body: { scope: "DEPARTMENT", departmentId } },
    { scope: "POSITION", body: { scope: "POSITION", positionId } },
    { scope: "JOB", body: { scope: "JOB", jobId } },
    {
      scope: "EMPLOYEE",
      body: { scope: "EMPLOYEE", employeeId: adminEmployee.id },
    },
  ];

  for (const item of profileScopes) {
    const res = await api(cookies, "POST", `${prefix}/entity-profiles`, item.body);
    assert.equal(res.statusCode, 201, `${item.scope} profile: ${res.payload}`);
    profiles[item.scope] = parseData(res).id;
  }

  const companyGoalRes = await api(
    cookies,
    "POST",
    `${prefix}/entity-profiles/${profiles.COMPANY}/goal-definitions`,
    { title: "Company OKR", source: "MANAGER" },
  );
  assertOk(companyGoalRes, "company goal");
  const companyDefId = parseData(companyGoalRes).id;

  const approveCompanyGoal = await api(
    cookies,
    "POST",
    `${prefix}/goal-definitions/${companyDefId}/approve`,
  );
  assertOk(approveCompanyGoal, "approve company goal");

  const deptGoalRes = await api(
    cookies,
    "POST",
    `${prefix}/entity-profiles/${profiles.DEPARTMENT}/goal-definitions`,
    { title: "Dept goal", source: "MANAGER" },
  );
  assertOk(deptGoalRes, "dept goal");
  const deptDefId = parseData(deptGoalRes).id;
  await api(cookies, "POST", `${prefix}/goal-definitions/${deptDefId}/approve`);

  const alignRes = await api(cookies, "POST", `${prefix}/goal-alignments`, {
    fromDefinitionId: deptDefId,
    toDefinitionId: companyDefId,
    alignmentType: "VERTICAL",
  });
  assert.equal(alignRes.statusCode, 201, alignRes.payload);

  const applyCompanyProfile = await api(
    cookies,
    "POST",
    `${prefix}/entity-profiles/${profiles.COMPANY}/apply`,
    {},
  );
  assertOk(applyCompanyProfile, "apply company profile");

  const applyDeptProfile = await api(
    cookies,
    "POST",
    `${prefix}/entity-profiles/${profiles.DEPARTMENT}/apply`,
    {},
  );
  assertOk(applyDeptProfile, "apply department profile");

  const linesRes = await api(
    cookies,
    "PUT",
    `${prefix}/entity-profiles/${profiles.JOB}/competency-lines`,
    {
      competencies: [
        {
          competencyId,
          requiredLevelId: levelId,
          importance: "IMPORTANT",
        },
      ],
    },
  );
  assertOk(linesRes, "competency lines");

  const submitRes = await api(
    cookies,
    "POST",
    `${prefix}/entity-profiles/${profiles.JOB}/competency-section/submit`,
    {},
  );
  assertOk(submitRes, "competency submit");

  const applyJobProfile = await api(
    cookies,
    "POST",
    `${prefix}/entity-profiles/${profiles.JOB}/apply`,
    {},
  );
  assertOk(applyJobProfile, "apply job profile");

  const activeJobProfile = await prisma.entityProfile.findUnique({
    where: { id: profiles.JOB },
    select: { status: true },
  });
  assert.equal(activeJobProfile.status, "ACTIVE");

  const resolveRes = await api(
    cookies,
    "GET",
    `${prefix}/employees/${adminEmployee.id}/profile-resolution?asOfDate=${asOfDate}`,
  );
  assertOk(resolveRes, "profile-resolution");
  const resolution = parseData(resolveRes);
  assert.equal(resolution.context?.companyId, companyId);
  assert.equal(resolution.context?.positionJobRequirementStatus, "VALID");
  assert.ok(
    Array.isArray(resolution.goals) && resolution.goals.length >= 1,
    "expected aligned goals in resolution",
  );
  assert.ok(
    resolution.competencies?.some((row) => row.scope === "JOB"),
    "expected JOB competency lines",
  );

  const cycleRes = await api(cookies, "POST", `${prefix}/evaluation-cycles`, {
    name: `Cycle ${tag}`,
    evaluationCategory: "PERFORMANCE",
    periodType: "ANNUAL",
    startDate: "2024-01-01",
    endDate: "2024-12-31",
    status: "ACTIVE",
    allowSelf: true,
  });
  assert.equal(cycleRes.statusCode, 201, cycleRes.payload);
  const cycleId = parseData(cycleRes).id;

  const evalAssignRes = await api(
    cookies,
    "POST",
    `${prefix}/evaluation-cycles/${cycleId}/assignments`,
    {
      evaluatorEmployeeId: adminEmployee.id,
      evaluateeEmployeeId: adminEmployee.id,
      evaluationDirection: "SELF",
      evaluateePositionAssignmentId: positionAssignmentId,
    },
  );
  assert.equal(evalAssignRes.statusCode, 201, evalAssignRes.payload);
  const evaluationAssignmentId = parseData(evalAssignRes).id;

  const snapRes = await api(
    cookies,
    "POST",
    `${prefix}/evaluation-assignments/${evaluationAssignmentId}/profile-snapshot?asOfDate=${asOfDate}`,
  );
  assertOk(snapRes, "profile snapshot");
  const snapshotPayload = parseData(snapRes);
  const capturedGoals = snapshotPayload.snapshot?.profileResolution?.goals ?? [];
  assert.ok(capturedGoals.length >= 1);

  await api(
    cookies,
    "PUT",
    `${prefix}/entity-profiles/${profiles.JOB}/competency-lines`,
    {
      competencies: [
        {
          competencyId,
          requiredLevelId: levelId,
          importance: "CRITICAL",
        },
      ],
    },
  ).catch(() => {
    /* profile ACTIVE — lines may reject; mutate goal title instead */
  });

  await prisma.performanceGoalDefinition.update({
    where: { id: companyDefId },
    data: { title: `Mutated after snapshot ${tag}` },
  });

  const rowAfter = await prisma.evaluationAssignment.findUnique({
    where: { id: evaluationAssignmentId },
    select: { snapshot: true },
  });
  const frozenTitle = rowAfter.snapshot?.profileResolution?.goals?.find(
    (g) => g.data?.id === companyDefId,
  )?.data?.title;
  assert.equal(frozenTitle, "Company OKR");

  const otherCompanyRes = await injectWithCookies(app, superLogin.cookies, {
    method: "POST",
    url: "/api/admin/companies",
    payload: {
      company: {
        name: `Other ${tag}`,
        industry: "Other",
        region: "IRAN",
      },
      admin: {
        firstName: "Other",
        lastName: "Admin",
        username: `oth_${tag}`,
        email: `oth_${tag}@example.com`,
        password: adminPassword,
      },
    },
  });
  assert.equal(otherCompanyRes.statusCode, 201);
  const otherCompanyId = otherCompanyRes.json().data.id;
  const otherLogin = await login(app, `oth_${tag}`, adminPassword);

  const crossTenant = await injectWithCookies(app, otherLogin.cookies, {
    method: "GET",
    url: `/api/companies/${companyId}/employees/${adminEmployee.id}/profile-resolution`,
  });
  assert.equal(crossTenant.statusCode, 403);

  const endedRes = await api(
    cookies,
    "POST",
    `${prefix}/employees/${adminEmployee.id}/position-assignments/${positionAssignmentId}/end`,
    { endDate: "2024-12-31" },
  );
  assertOk(endedRes, "end position assignment");

  const resolveNoPrimary = await api(
    cookies,
    "GET",
    `${prefix}/employees/${adminEmployee.id}/profile-resolution?asOfDate=2025-01-01`,
  );
  assertOk(resolveNoPrimary, "resolution after end");
  const afterEnd = parseData(resolveNoPrimary);
  assert.notEqual(afterEnd.context?.positionJobRequirementStatus, "VALID");

  const historicalRes = await api(
    cookies,
    "POST",
    `${prefix}/employees/${adminEmployee.id}/position-assignments`,
    {
      positionId,
      startDate: "2025-02-01",
      endDate: "2025-06-01",
      isPrimary: true,
    },
  );
  assert.equal(historicalRes.statusCode, 201, historicalRes.payload);
});

test("second company admin cannot read first tenant resolution", async (t) => {
  if (skipWithoutDatabase(t) || !ctx.companyId || !ctx.employeeId) {
    t.skip("matrix world not built");
    return;
  }
  const tag = uniqueRunTag();
  const superLogin = await trySuperAdminLogin(t);
  if (!superLogin) {
    return;
  }
  const createRes = await injectWithCookies(app, superLogin.cookies, {
    method: "POST",
    url: "/api/admin/companies",
    payload: {
      company: {
        name: `Isolated ${tag}`,
        industry: "Tech",
        region: "IRAN",
      },
      admin: {
        firstName: "Iso",
        lastName: "Lated",
        username: `iso_${tag}`,
        email: `iso_${tag}@example.com`,
        password: "Passw0rd!",
      },
    },
  });
  assert.equal(createRes.statusCode, 201);
  const isolatedLogin = await login(app, `iso_${tag}`, "Passw0rd!");
  const forbidden = await injectWithCookies(app, isolatedLogin.cookies, {
    method: "GET",
    url: `/api/companies/${ctx.companyId}/employees/${ctx.employeeId}/profile-resolution`,
  });
  assert.equal(forbidden.statusCode, 403);
});