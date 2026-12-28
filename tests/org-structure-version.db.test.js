import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { applyOrgStructureSnapshotToLive } from "../src/modules/org-structure-version/org-structure-version-apply-snapshot.service.js";
import { captureLiveOrgStructureSnapshot } from "../src/modules/org-structure-version/live-structure-snapshot.capture.js";
import { isOrgStructureSnapshotOwnedPositionRelation } from "../src/modules/org-structure-version/org-structure-position-relation-snapshot.util.js";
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
  jobLevels: [],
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

const defaultRelationStart = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};

test("captureLiveOrgStructureSnapshot captures only primary MANAGERIAL relations", async (t) => {
  if (skipWithoutDatabase(t)) return;

  const companyId = randomUUID();
  const parentId = randomUUID();
  const childMgrId = randomUUID();
  const childOtherId = randomUUID();
  const relMgrId = randomUUID();
  const relReportingId = randomUUID();
  const relSupervisoryId = randomUUID();
  const tag = uniqueRunTag();

  await prisma.company.create({
    data: {
      id: companyId,
      name: `OSV Capture Rel ${tag}`,
      industry: "Technology",
      region: "IRAN",
    },
  });

  await prisma.position.createMany({
    data: [
      {
        id: parentId,
        companyId,
        positionCode: `P-${tag}`,
        title: `Parent ${tag}`,
        status: "ACTIVE",
      },
      {
        id: childMgrId,
        companyId,
        positionCode: `C1-${tag}`,
        title: `Child Mgr ${tag}`,
        status: "ACTIVE",
      },
      {
        id: childOtherId,
        companyId,
        positionCode: `C2-${tag}`,
        title: `Child Other ${tag}`,
        status: "ACTIVE",
      },
    ],
  });

  const startDate = defaultRelationStart();
  await prisma.positionRelation.createMany({
    data: [
      {
        id: relMgrId,
        companyId,
        parentPositionId: parentId,
        childPositionId: childMgrId,
        relationType: "MANAGERIAL",
        isPrimary: true,
        status: "ACTIVE",
        startDate,
      },
      {
        id: relReportingId,
        companyId,
        parentPositionId: parentId,
        childPositionId: childOtherId,
        relationType: "REPORTING",
        isPrimary: true,
        status: "ACTIVE",
        startDate,
      },
      {
        id: relSupervisoryId,
        companyId,
        parentPositionId: parentId,
        childPositionId: childOtherId,
        relationType: "SUPERVISORY",
        isPrimary: true,
        status: "ACTIVE",
        startDate,
      },
    ],
  });

  try {
    const payload = await captureLiveOrgStructureSnapshot(prisma, {
      companyId,
      asOfDate: startDate,
    });
    assert.equal(payload.positionRelations.length, 1);
    assert.equal(payload.positionRelations[0].entityId, relMgrId);
    assert.equal(payload.positionRelations[0].relationType, "MANAGERIAL");
    for (const rel of payload.positionRelations) {
      assert.ok(isOrgStructureSnapshotOwnedPositionRelation(rel));
    }
  } finally {
    await prisma.positionRelation.deleteMany({ where: { companyId } });
    await prisma.position.deleteMany({ where: { companyId } });
    await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  }
});

test("applyOrgStructureSnapshotToLive does not close REPORTING or SUPERVISORY relations", async (t) => {
  if (skipWithoutDatabase(t)) return;

  const companyId = randomUUID();
  const parentId = randomUUID();
  const childInSnapId = randomUUID();
  const childSideId = randomUUID();
  const relInSnapId = randomUUID();
  const relReportingId = randomUUID();
  const relSupervisoryId = randomUUID();
  const relOwnedOrphanId = randomUUID();
  const tag = uniqueRunTag();
  const startDate = new Date(Date.UTC(2020, 0, 1));
  const effectiveFrom = toDateOnly(new Date());

  await prisma.company.create({
    data: {
      id: companyId,
      name: `OSV Apply Rel ${tag}`,
      industry: "Technology",
      region: "IRAN",
    },
  });

  await prisma.position.createMany({
    data: [
      {
        id: parentId,
        companyId,
        positionCode: `P-${tag}`,
        title: `Parent ${tag}`,
        status: "ACTIVE",
      },
      {
        id: childInSnapId,
        companyId,
        positionCode: `CS-${tag}`,
        title: `InSnap ${tag}`,
        status: "ACTIVE",
      },
      {
        id: childSideId,
        companyId,
        positionCode: `CO-${tag}`,
        title: `Side ${tag}`,
        status: "ACTIVE",
      },
    ],
  });

  await prisma.positionRelation.createMany({
    data: [
      {
        id: relInSnapId,
        companyId,
        parentPositionId: parentId,
        childPositionId: childInSnapId,
        relationType: "MANAGERIAL",
        isPrimary: true,
        status: "ACTIVE",
        startDate,
      },
      {
        id: relOwnedOrphanId,
        companyId,
        parentPositionId: parentId,
        childPositionId: childSideId,
        relationType: "MANAGERIAL",
        isPrimary: true,
        status: "ACTIVE",
        startDate,
      },
      {
        id: relReportingId,
        companyId,
        parentPositionId: parentId,
        childPositionId: childSideId,
        relationType: "REPORTING",
        isPrimary: true,
        status: "ACTIVE",
        startDate,
      },
      {
        id: relSupervisoryId,
        companyId,
        parentPositionId: parentId,
        childPositionId: childSideId,
        relationType: "SUPERVISORY",
        isPrimary: true,
        status: "ACTIVE",
        startDate,
      },
    ],
  });

  try {
    await prisma.$transaction(async (tx) => {
      await applyOrgStructureSnapshotToLive(tx, {
        companyId,
        content: {
          ...emptySnapshotShell(),
          positions: [
            {
              entityId: parentId,
              departmentEntityId: null,
              departmentName: null,
              title: `Parent ${tag}`,
              positionCode: `P-${tag}`,
              capacity: 1,
              status: "ACTIVE",
              isManagerial: true,
            },
            {
              entityId: childInSnapId,
              departmentEntityId: null,
              departmentName: null,
              title: `InSnap ${tag}`,
              positionCode: `CS-${tag}`,
              capacity: 1,
              status: "ACTIVE",
              isManagerial: false,
            },
          ],
          positionRelations: [
            {
              entityId: relInSnapId,
              parentPositionEntityId: parentId,
              childPositionEntityId: childInSnapId,
              parentPositionTitle: `Parent ${tag}`,
              childPositionTitle: `InSnap ${tag}`,
              relationType: "MANAGERIAL",
              isPrimary: true,
              startDate: toDateOnly(startDate),
              endDate: null,
              status: "ACTIVE",
            },
          ],
        },
        effectiveFrom,
      });
    });

    const [reporting, supervisory, ownedOrphan, inSnap] = await Promise.all([
      prisma.positionRelation.findFirst({ where: { id: relReportingId } }),
      prisma.positionRelation.findFirst({ where: { id: relSupervisoryId } }),
      prisma.positionRelation.findFirst({ where: { id: relOwnedOrphanId } }),
      prisma.positionRelation.findFirst({ where: { id: relInSnapId } }),
    ]);

    assert.equal(reporting?.status, "ACTIVE", "REPORTING must stay active");
    assert.equal(supervisory?.status, "ACTIVE", "SUPERVISORY must stay active");
    assert.equal(inSnap?.status, "ACTIVE", "in-snapshot managerial stays active");
    assert.equal(ownedOrphan?.status, "INACTIVE", "owned orphan managerial must close");
    assert.ok(ownedOrphan?.endDate, "owned orphan gets endDate");
  } finally {
    await prisma.positionStructureInterval.deleteMany({ where: { companyId } });
    await prisma.positionRelation.deleteMany({ where: { companyId } });
    await prisma.position.deleteMany({ where: { companyId } });
    await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  }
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

test("restore preview and from-base respect BLOCKING assignment conflicts", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!ensureSuperAdminSeedVars(t)) return;

  const tag = uniqueRunTag();
  const superLogin = await login(
    app,
    process.env.SUPER_ADMIN_USERNAME,
    process.env.SUPER_ADMIN_PASSWORD,
  );

  const adminPassword = "Passw0rd!";
  const adminUsername = `osv_restore_${tag}`;
  const createCompanyRes = await injectWithCookies(app, superLogin.cookies, {
    method: "POST",
    url: "/api/admin/companies",
    payload: {
      company: {
        name: `OSV Restore ${tag}`,
        industry: "Technology",
        region: "IRAN",
      },
      admin: {
        firstName: "R",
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

  const levelsListRes = await injectWithCookies(app, cookies, {
    method: "GET",
    url: `${prefix}/department-organizational-levels?page=1&pageSize=20`,
  });
  assert.ok(levelsListRes.statusCode === 200, levelsListRes.payload);
  const levelId =
    levelsListRes.json().data?.items?.[0]?.id ?? levelsListRes.json().data?.[0]?.id;
  assert.ok(levelId, "company should have default organizational levels");

  const deptBootstrap = await injectWithCookies(app, cookies, {
    method: "POST",
    url: `${prefix}/departments`,
    payload: {
      name: `واحد bootstrap ${tag}`,
      code: `DB-${tag}`,
      status: "ACTIVE",
      organizationalLevelId: levelId,
      structuralEffectiveFrom: "2020-01-01",
    },
  });
  assert.ok(deptBootstrap.statusCode >= 200 && deptBootstrap.statusCode < 300, deptBootstrap.payload);
  const bootstrapDeptId = deptBootstrap.json().data.id;

  await injectWithCookies(app, cookies, {
    method: "POST",
    url: "/api/company/positions",
    payload: {
      title: `پست bootstrap ${tag}`,
      departmentId: bootstrapDeptId,
      positionCode: `BP-${tag}`,
      status: "ACTIVE",
      structuralEffectiveFrom: "2020-01-01",
    },
  });

  const v1Res = await injectWithCookies(app, cookies, {
    method: "POST",
    url: `${prefix}/org-structure/versions/from-live`,
    payload: { title: `Snap ${tag}` },
  });
  assert.equal(v1Res.statusCode, 201, v1Res.payload);
  const v1Id = v1Res.json().data.id;

  const previewOk = await injectWithCookies(app, cookies, {
    method: "GET",
    url: `${prefix}/org-structure/versions/${v1Id}/restore-preview`,
  });
  assert.equal(previewOk.statusCode, 200);
  assert.equal(previewOk.json().data.canCreateProposedVersion, true);

  const fromBaseOk = await injectWithCookies(app, cookies, {
    method: "POST",
    url: `${prefix}/org-structure/versions/from-base/${v1Id}`,
    payload: { title: `Restored OK ${tag}` },
  });
  assert.equal(fromBaseOk.statusCode, 201, fromBaseOk.payload);

  const newPosRes = await injectWithCookies(app, cookies, {
    method: "POST",
    url: "/api/company/positions",
    payload: {
      title: `پست بعد از نسخه ${tag}`,
      departmentId: bootstrapDeptId,
      positionCode: `RST-${tag}`,
      status: "ACTIVE",
      structuralEffectiveFrom: "2020-01-01",
    },
  });
  assert.ok(newPosRes.statusCode >= 200 && newPosRes.statusCode < 300, newPosRes.payload);
  const newPositionId = newPosRes.json().data.id;

  const adminEmployee = await prisma.employee.findFirst({
    where: { companyId, person: { user: { username: adminUsername } } },
    select: { id: true },
  });
  assert.ok(adminEmployee?.id);

  const assignRes = await injectWithCookies(app, cookies, {
    method: "POST",
    url: `${prefix}/employees/${adminEmployee.id}/position-assignments`,
    payload: {
      positionId: newPositionId,
      startDate: "2024-02-01",
      isPrimary: true,
      workDepartmentId: bootstrapDeptId,
    },
  });
  assert.equal(assignRes.statusCode, 201, assignRes.payload);

  const previewBlocked = await injectWithCookies(app, cookies, {
    method: "GET",
    url: `${prefix}/org-structure/versions/${v1Id}/restore-preview`,
  });
  assert.equal(previewBlocked.statusCode, 200);
  const blocked = previewBlocked.json().data;
  assert.equal(blocked.canCreateProposedVersion, false);
  assert.ok(blocked.blocking.length >= 1);
  assert.ok(
    blocked.assignmentConflicts.some((row) => row.level === "BLOCKING"),
  );

  const fromBaseBlocked = await injectWithCookies(app, cookies, {
    method: "POST",
    url: `${prefix}/org-structure/versions/from-base/${v1Id}`,
    payload: { title: `Should fail ${tag}` },
  });
  assert.equal(fromBaseBlocked.statusCode, 409, fromBaseBlocked.payload);
  assert.equal(fromBaseBlocked.json().code, "ORG_STRUCTURE_RESTORE_BLOCKED");
});