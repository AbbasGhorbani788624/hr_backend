import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { applyOrgStructureSnapshotToLive } from "../src/modules/org-structure-version/org-structure-version-apply-snapshot.service.js";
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

/** @type {import('fastify').FastifyInstance | undefined} */
let app;

/** @type {import('@prisma/client').PrismaClient | undefined} */
let prisma;

const emptySnapshotShell = () => ({
  orgLevels: [],
  jobFamilies: [],
  jobs: [],
  departments: [],
  positions: [],
  positionRelations: [],
});

before(async (t) => {
  if (skipWithoutDatabase(t)) return;
  ensureJwtSecrets();
  if (!ensureSuperAdminSeedVars(t)) return;
  await applyGoalAlignmentConstraints();
  const appModule = await import("../src/app.js");
  app = appModule.default;
  const { PrismaClient } = await import("@prisma/client");
  prisma = new PrismaClient();
});

after(async () => {
  await prisma?.$disconnect();
});

test("org-structure-version compare API returns orgLevels and jobLevels diff shape", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!ensureSuperAdminSeedVars(t)) return;

  const tag = uniqueRunTag();
  const superLogin = await login(
    app,
    process.env.SUPER_ADMIN_USERNAME,
    process.env.SUPER_ADMIN_PASSWORD,
  );

  const adminPassword = "Passw0rd!";
  const adminUsername = `osv_${tag}`;
  const createCompanyRes = await injectWithCookies(app, superLogin.cookies, {
    method: "POST",
    url: "/api/admin/companies",
    payload: {
      company: {
        name: `OSV Compare ${tag}`,
        industry: "Technology",
        region: "IRAN",
      },
      admin: {
        firstName: "O",
        lastName: "S",
        username: adminUsername,
        email: `${adminUsername}@example.com`,
        password: adminPassword,
      },
    },
  });
  assert.equal(createCompanyRes.statusCode, 201);
  const companyId = createCompanyRes.json().data.id;
  const adminLogin = await login(app, adminUsername, adminPassword);
  const cookies = adminLogin.cookies;
  const prefix = `/api/companies/${companyId}`;

  const v1Res = await injectWithCookies(app, cookies, {
    method: "POST",
    url: `${prefix}/org-structure/versions/from-live`,
    payload: { title: `Snap v1 ${tag}` },
  });
  assert.equal(v1Res.statusCode, 201, v1Res.payload);
  const v1Id = v1Res.json().data.id;

  const v1ContentRes = await injectWithCookies(app, cookies, {
    method: "GET",
    url: `${prefix}/org-structure/versions/${v1Id}/content`,
  });
  assert.equal(v1ContentRes.statusCode, 200, v1ContentRes.payload);
  const orgLevels = v1ContentRes.json().data.orgLevels ?? [];
  assert.ok(orgLevels.length > 0, "company should have default org levels in snapshot");
  const levelRow =
    orgLevels.find((row) => row.code === "MANAGEMENT") ?? orgLevels[0];
  const levelId = levelRow.entityId;
  const renamed = `مدیریت تغییرنام ${tag}`;
  await prisma.departmentOrganizationalLevel.update({
    where: { id: levelId },
    data: { name: renamed },
  });

  const v2Res = await injectWithCookies(app, cookies, {
    method: "POST",
    url: `${prefix}/org-structure/versions/from-live`,
    payload: { title: `Snap v2 ${tag}` },
  });
  assert.equal(v2Res.statusCode, 201);
  const v2Id = v2Res.json().data.id;

  const compareRes = await injectWithCookies(app, cookies, {
    method: "GET",
    url: `${prefix}/org-structure/versions/compare?leftVersionId=${v1Id}&rightVersionId=${v2Id}`,
  });
  assert.equal(compareRes.statusCode, 200);
  const data = compareRes.json().data;

  for (const key of [
    "orgLevels",
    "departments",
    "positions",
    "positionRelations",
    "jobFamilies",
    "jobLevels",
    "jobs",
    "positionJobLinks",
    "positionFacets",
  ]) {
    assert.ok(data[key], `missing compare section: ${key}`);
  }

  assert.ok(
    data.orgLevels.summary.changed >= 1 || data.orgLevels.summary.added + data.orgLevels.summary.removed > 0,
    "expected org level diff after rename",
  );
  assert.ok(Array.isArray(data.jobLevels.added));
  assert.ok(data.jobLevels.summary);
});

test("applyOrgStructureSnapshotToLive keeps job level orphan outside snapshot", async (t) => {
  if (skipWithoutDatabase(t)) return;

  const companyId = randomUUID();
  const orphanId = randomUUID();
  const inSnapId = randomUUID();
  const tag = uniqueRunTag();

  await prisma.company.create({
    data: {
      id: companyId,
      name: `OSV Apply JL ${tag}`,
      industry: "Technology",
      region: "IRAN",
    },
  });

  await prisma.jobLevel.createMany({
    data: [
      {
        id: orphanId,
        companyId,
        name: `Orphan ${tag}`,
        code: `O-${tag}`,
        rank: 50,
      },
      {
        id: inSnapId,
        companyId,
        name: `InSnap ${tag}`,
        code: `I-${tag}`,
        rank: 10,
      },
    ],
  });

  try {
    await prisma.$transaction(async (tx) => {
      await applyOrgStructureSnapshotToLive(tx, {
        companyId,
        content: {
          ...emptySnapshotShell(),
          jobLevels: [
            {
              entityId: inSnapId,
              name: `InSnap Updated ${tag}`,
              code: `I-${tag}`,
              rank: 10,
              description: null,
            },
          ],
        },
        effectiveFrom: toDateOnly(new Date()),
      });
    });

    const [orphan, inSnap] = await Promise.all([
      prisma.jobLevel.findFirst({ where: { id: orphanId, companyId } }),
      prisma.jobLevel.findFirst({ where: { id: inSnapId, companyId } }),
    ]);
    assert.ok(orphan, "orphan job level must remain in database");
    assert.equal(inSnap?.name, `InSnap Updated ${tag}`);
  } finally {
    await prisma.jobLevelStructureInterval.deleteMany({ where: { companyId } });
    await prisma.jobLevel.deleteMany({ where: { companyId } });
    await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  }
});