import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import {
  applyGoalAlignmentConstraints,
  ensureJwtSecrets,
  ensureSuperAdminSeedVars,
  injectWithCookies,
  login,
  skipWithoutDatabase,
  uniqueRunTag,
} from "./helpers/matrix-db-harness.js";
import { toDateOnly } from "../src/modules/profile-resolution/assignment-resolution.js";
import { createOrgStructureVersionFromLive } from "../src/modules/org-structure-version/org-structure-version.service.js";
import {
  approveOrgStructureVersion,
  publishOrgStructureVersion,
} from "../src/modules/org-structure-version/org-structure-version-workflow.service.js";
/** @type {import('fastify').FastifyInstance | undefined} */
let app;

/** @type {import('@prisma/client').PrismaClient | undefined} */
let prisma;

/** @type {string | undefined} */
let superAdminUserId;

before(async (t) => {
  if (skipWithoutDatabase(t)) return;
  ensureJwtSecrets();
  if (!ensureSuperAdminSeedVars(t)) return;
  await applyGoalAlignmentConstraints();
  const appModule = await import("../src/app.js");
  app = appModule.default;
  const { PrismaClient } = await import("@prisma/client");
  prisma = new PrismaClient();
  const user = await prisma.user.findFirst({
    where: { username: process.env.SUPER_ADMIN_USERNAME },
    select: { id: true },
  });
  superAdminUserId = user?.id;
});

after(async () => {
  await prisma?.$disconnect();
});

const seedSnapshotDepartmentCycle = async (companyId, versionId) => {
  const e1 = randomUUID();
  const e2 = randomUUID();
  await prisma.orgStructureVersionDepartment.createMany({
    data: [
      {
        id: randomUUID(),
        versionId,
        companyId,
        entityId: e1,
        parentEntityId: e2,
        name: "Unit A",
        code: "UA",
        isSalesUnit: false,
        status: "ACTIVE",
      },
      {
        id: randomUUID(),
        versionId,
        companyId,
        entityId: e2,
        parentEntityId: e1,
        name: "Unit B",
        code: "UB",
        isSalesUnit: false,
        status: "ACTIVE",
      },
    ],
  });
};

test("HTTP POST activate returns 409 ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED when preflight blocks", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId || !app) {
    t.skip("missing app or super admin");
    return;
  }

  const tag = uniqueRunTag();
  const superLogin = await login(
    app,
    process.env.SUPER_ADMIN_USERNAME,
    process.env.SUPER_ADMIN_PASSWORD,
  );

  const createCompanyRes = await injectWithCookies(app, superLogin.cookies, {
    method: "POST",
    url: "/api/admin/companies",
    payload: {
      company: { name: `ActAPI ${tag}`, industry: "Technology", region: "IRAN" },
      admin: {
        firstName: "A",
        lastName: "P",
        username: `actapi_${tag}`,
        email: `actapi_${tag}@example.com`,
        password: "Passw0rd!",
      },
    },
  });
  assert.equal(createCompanyRes.statusCode, 201);
  const companyId = createCompanyRes.json().data.id;
  const adminLogin = await login(app, `actapi_${tag}`, "Passw0rd!");
  const cookies = adminLogin.cookies;
  const prefix = `/api/companies/${companyId}`;

  const version = await createOrgStructureVersionFromLive(prisma, {
    companyId,
    actorUserId: superAdminUserId,
    title: `Act HTTP ${tag}`,
  });
  const effectiveFrom = toDateOnly(new Date());
  await approveOrgStructureVersion(prisma, {
    companyId,
    versionId: version.id,
    actorUserId: superAdminUserId,
    effectiveFrom,
  });
  await publishOrgStructureVersion(prisma, {
    companyId,
    versionId: version.id,
    actorUserId: superAdminUserId,
  });
  await seedSnapshotDepartmentCycle(companyId, version.id);

  const companyBefore = await prisma.company.findFirst({
    where: { id: companyId },
    select: { operationalOrgStructureVersionId: true },
  });

  const res = await injectWithCookies(app, cookies, {
    method: "POST",
    url: `${prefix}/org-structure/versions/${version.id}/activate`,
    payload: {},
  });

  assert.equal(res.statusCode, 409, res.payload);
  const body = res.json();
  assert.equal(body.code, "ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED");
  assert.equal(body.success, false);

  const companyAfter = await prisma.company.findFirst({
    where: { id: companyId },
    select: { operationalOrgStructureVersionId: true },
  });
  assert.equal(
    companyAfter?.operationalOrgStructureVersionId,
    companyBefore?.operationalOrgStructureVersionId,
  );

  await prisma.orgStructureVersionStatusHistory.deleteMany({ where: { companyId } });
  await prisma.orgStructureVersion.deleteMany({ where: { companyId } });
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
});

test("HTTP POST activate returns success shape when activate succeeds on bare company", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId || !app) {
    t.skip("missing app or super admin");
    return;
  }

  const tag = uniqueRunTag();
  const companyId = randomUUID();
  await prisma.company.create({
    data: {
      id: companyId,
      name: `ActOK ${tag}`,
      industry: "Technology",
      region: "IRAN",
    },
  });

  const superLogin = await login(
    app,
    process.env.SUPER_ADMIN_USERNAME,
    process.env.SUPER_ADMIN_PASSWORD,
  );

  const version = await createOrgStructureVersionFromLive(prisma, {
    companyId,
    actorUserId: superAdminUserId,
    title: `OK ${tag}`,
  });
  const effectiveFrom = toDateOnly(new Date());
  await approveOrgStructureVersion(prisma, {
    companyId,
    versionId: version.id,
    actorUserId: superAdminUserId,
    effectiveFrom,
  });
  await publishOrgStructureVersion(prisma, {
    companyId,
    versionId: version.id,
    actorUserId: superAdminUserId,
  });

  const res = await injectWithCookies(app, superLogin.cookies, {
    method: "POST",
    url: `/api/companies/${companyId}/org-structure/versions/${version.id}/activate`,
    payload: {},
  });

  assert.equal(res.statusCode, 200, res.payload);
  const body = res.json();
  assert.equal(body.success, true);
  assert.equal(body.data?.isOperationalForCompany, true);

  const company = await prisma.company.findFirst({
    where: { id: companyId },
    select: { operationalOrgStructureVersionId: true },
  });
  assert.equal(company?.operationalOrgStructureVersionId, version.id);

  await prisma.orgStructureVersionStatusHistory.deleteMany({ where: { companyId } });
  await prisma.orgStructureVersion.deleteMany({ where: { companyId } });
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
});