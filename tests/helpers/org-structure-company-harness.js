import assert from "node:assert/strict";
import { injectWithCookies, login } from "./matrix-db-harness.js";

/** @type {import('fastify').FastifyInstance | undefined} */
let boundApp;

/** @type {string | undefined} */
let cachedSuperAdminCookies;

export const bindOrgStructureHarnessApp = (fastifyApp) => {
  boundApp = fastifyApp;
};

const superAdminCookies = async () => {
  const app = appOrThrow();
  if (!cachedSuperAdminCookies) {
    const superLogin = await login(
      app,
      process.env.SUPER_ADMIN_USERNAME,
      process.env.SUPER_ADMIN_PASSWORD,
    );
    cachedSuperAdminCookies = superLogin.cookies;
  }
  return cachedSuperAdminCookies;
};

const appOrThrow = () => {
  if (!boundApp) {
    throw new Error("bindOrgStructureHarnessApp(app) must run in before()");
  }
  return boundApp;
};

export const createCompanyWithAdmin = async (tag) => {
  const app = appOrThrow();
  const adminUsername = `osd_${tag}`;
  const adminPassword = "Passw0rd!";
  const res = await injectWithCookies(app, await superAdminCookies(), {
    method: "POST",
    url: "/api/admin/companies",
    payload: {
      company: {
        name: `Draft Deact ${tag}`,
        industry: "Technology",
        region: "IRAN",
      },
      admin: {
        firstName: "D",
        lastName: "T",
        username: adminUsername,
        email: `${adminUsername}@example.com`,
        password: adminPassword,
      },
    },
  });
  assert.equal(res.statusCode, 201, res.payload);
  const companyId = res.json().data.id;
  const adminLogin = await login(app, adminUsername, adminPassword);
  return {
    companyId,
    cookies: adminLogin.cookies,
    prefix: `/api/companies/${companyId}`,
    adminPassword,
    adminUsername,
  };
};

export const cleanupCompany = async (prisma, companyId) => {
  await prisma.orgStructureVersionStatusHistory.deleteMany({ where: { companyId } });
  await prisma.orgStructureVersion.deleteMany({ where: { companyId } });
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
};

export const assertOk = (response, label) => {
  assert.ok(
    response.statusCode >= 200 && response.statusCode < 300,
    `${label}: HTTP ${response.statusCode} — ${response.payload}`,
  );
};

/** واحد، شغل و پست فعال بدون انتساب کارمند. */
export const seedIsolatedLiveTriad = async (
  cookies,
  prefix,
  tag,
  { structuralEffectiveFrom = "2020-01-01" } = {},
) => {
  const app = appOrThrow();
  const deptRes = await injectWithCookies(app, cookies, {
    method: "POST",
    url: `${prefix}/departments`,
    payload: {
      name: `Unit ${tag}`,
      code: `U-${tag}`,
      status: "ACTIVE",
      structuralEffectiveFrom,
    },
  });
  assertOk(deptRes, "live department");
  const departmentId = deptRes.json().data.id;

  const jobRes = await injectWithCookies(app, cookies, {
    method: "POST",
    url: "/api/company/jobs",
    payload: {
      title: `Job ${tag}`,
      code: `J-${tag}`,
      status: "ACTIVE",
      structuralEffectiveFrom,
    },
  });
  assertOk(jobRes, "live job");
  const jobId = jobRes.json().data.id;

  const posRes = await injectWithCookies(app, cookies, {
    method: "POST",
    url: "/api/company/positions",
    payload: {
      title: `Position ${tag}`,
      departmentId,
      positionCode: `P-${tag}`,
      status: "ACTIVE",
      structuralEffectiveFrom,
    },
  });
  assertOk(posRes, "live position");
  const positionId = posRes.json().data.id;

  return { departmentId, jobId, positionId };
};

export const createDraftFromLive = async (cookies, prefix, title) => {
  const app = appOrThrow();
  const res = await injectWithCookies(app, cookies, {
    method: "POST",
    url: `${prefix}/org-structure/versions/from-live`,
    payload: { title },
  });
  assert.equal(res.statusCode, 201, res.payload);
  return res.json().data.id;
};

export const patchDraftJob = (cookies, prefix, versionId, entityId, body) =>
  injectWithCookies(appOrThrow(), cookies, {
    method: "PATCH",
    url: `${prefix}/org-structure/versions/${versionId}/draft/jobs/${entityId}`,
    payload: body,
  });

export const patchDraftPosition = (cookies, prefix, versionId, entityId, body) =>
  injectWithCookies(appOrThrow(), cookies, {
    method: "PATCH",
    url: `${prefix}/org-structure/versions/${versionId}/draft/positions/${entityId}`,
    payload: body,
  });

export const patchDraftDepartment = (cookies, prefix, versionId, entityId, body) =>
  injectWithCookies(appOrThrow(), cookies, {
    method: "PATCH",
    url: `${prefix}/org-structure/versions/${versionId}/draft/departments/${entityId}`,
    payload: body,
  });