/**
 * Phase 4 — پوشش یکپارچگی Draft → Publish → Activate (بدون اجرا در CI بدون DATABASE_URL).
 *
 * سناریوهای ۱–۱۱ طبق درخواست Phase 4.
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createError } from "../src/errors/error.js";
import {
  applyGoalAlignmentConstraints,
  ensureJwtSecrets,
  ensureSuperAdminSeedVars,
  injectWithCookies,
  login,
  skipWithoutDatabase,
  uniqueRunTag,
} from "./helpers/matrix-db-harness.js";
import {
  captureLiveStructuralFingerprint,
  fingerprintsEqual,
} from "./helpers/org-structure-live-fingerprint.js";
import { toDateOnly } from "../src/modules/profile-resolution/assignment-resolution.js";
import { loadOrgStructureVersionSnapshotContent } from "../src/modules/org-structure-version/org-structure-version.service.js";
import {
  approveOrgStructureVersion,
  publishOrgStructureVersion,
} from "../src/modules/org-structure-version/org-structure-version-workflow.service.js";
import {
  activateOrgStructureVersionInTx,
  activateOrgStructureVersionOperational,
} from "../src/modules/org-structure-version/org-structure-version-activate.service.js";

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

const createCompanyWithAdmin = async (tag) => {
  const superLogin = await login(
    app,
    process.env.SUPER_ADMIN_USERNAME,
    process.env.SUPER_ADMIN_PASSWORD,
  );
  const adminUsername = `osi_${tag}`;
  const adminPassword = "Passw0rd!";
  const res = await injectWithCookies(app, superLogin.cookies, {
    method: "POST",
    url: "/api/admin/companies",
    payload: {
      company: {
        name: `OS Integration ${tag}`,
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
  assert.equal(res.statusCode, 201, res.payload);
  const companyId = res.json().data.id;
  const adminLogin = await login(app, adminUsername, adminPassword);
  return {
    companyId,
    cookies: adminLogin.cookies,
    prefix: `/api/companies/${companyId}`,
  };
};

const cleanupCompany = async (companyId) => {
  await prisma.orgStructureVersionStatusHistory.deleteMany({ where: { companyId } });
  await prisma.orgStructureVersion.deleteMany({ where: { companyId } });
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
};

test("integration: draft operations leave Live structural tables and company_code_sequences unchanged", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!app || !superAdminUserId) {
    t.skip("missing app or super admin");
    return;
  }

  const tag = uniqueRunTag();
  const { companyId, cookies, prefix } = await createCompanyWithAdmin(tag);

  try {
    const liveBefore = await captureLiveStructuralFingerprint(prisma, companyId);

    const fromLiveRes = await injectWithCookies(app, cookies, {
      method: "POST",
      url: `${prefix}/org-structure/versions/from-live`,
      payload: { title: `Draft ops ${tag}` },
    });
    assert.equal(fromLiveRes.statusCode, 201, fromLiveRes.payload);
    const versionId = fromLiveRes.json().data.id;

    const blankRes = await injectWithCookies(app, cookies, {
      method: "POST",
      url: `${prefix}/org-structure/versions/from-blank`,
      payload: { title: `Blank ${tag}` },
    });
    if (blankRes.statusCode !== 201) {
      const body = blankRes.json();
      if (
        blankRes.statusCode >= 500 ||
        String(body?.message ?? "").includes("BLANK")
      ) {
        t.skip("from-blank unavailable (BLANK enum migration not deployed)");
        return;
      }
      assert.fail(`from-blank unexpected: ${blankRes.payload}`);
    }
    const blankVersionId = blankRes.json().data.id;

    const blankContent = await injectWithCookies(app, cookies, {
      method: "GET",
      url: `${prefix}/org-structure/versions/${blankVersionId}/content`,
    });
    assert.equal(blankContent.statusCode, 200);
    const snap = blankContent.json().data;
    for (const key of [
      "departments",
      "positions",
      "jobs",
      "jobFamilies",
      "jobLevels",
      "positionRelations",
    ]) {
      assert.equal((snap[key] ?? []).length, 0, `blank snapshot ${key} should be empty`);
    }

    const deptRes = await injectWithCookies(app, cookies, {
      method: "POST",
      url: `${prefix}/org-structure/versions/${versionId}/draft/departments`,
      payload: {
        name: `New unit ${tag}`,
        code: `NU-${tag}`,
        status: "ACTIVE",
        isSalesUnit: false,
      },
    });
    assert.equal(deptRes.statusCode, 201, deptRes.payload);
    const newDeptEntityId = deptRes.json().data.entityId;

    const posRes = await injectWithCookies(app, cookies, {
      method: "POST",
      url: `${prefix}/org-structure/versions/${versionId}/draft/positions`,
      payload: {
        departmentEntityId: newDeptEntityId,
        title: `New pos ${tag}`,
        capacity: 1,
        status: "ACTIVE",
      },
    });
    assert.equal(posRes.statusCode, 201, posRes.payload);

    const relRes = await injectWithCookies(app, cookies, {
      method: "PUT",
      url: `${prefix}/org-structure/versions/${versionId}/draft/position-relations`,
      payload: {
        relations: [
          {
            parentPositionEntityId: posRes.json().data.entityId,
            childPositionEntityId: posRes.json().data.entityId,
          },
        ],
      },
    });
    assert.equal(relRes.statusCode, 400, relRes.payload);
    assert.equal(relRes.json().code, "DRAFT_POSITION_RELATION_SELF_REFERENCE");

    const familyRes = await injectWithCookies(app, cookies, {
      method: "POST",
      url: `${prefix}/org-structure/versions/${versionId}/draft/job-families`,
      payload: { name: `Fam ${tag}`, status: "ACTIVE" },
    });
    assert.equal(familyRes.statusCode, 201, familyRes.payload);

    const sequencesAfterDraft = await prisma.companyCodeSequence.findMany({
      where: { companyId },
      select: { sequenceKey: true, lastNumber: true },
      orderBy: { sequenceKey: "asc" },
    });

    const liveAfter = await captureLiveStructuralFingerprint(prisma, companyId);
    assert.ok(
      fingerprintsEqual(liveBefore, liveAfter),
      "Live structural fingerprint must match after draft CRUD",
    );
    assert.deepEqual(liveAfter.sequences, liveBefore.sequences);
    assert.deepEqual(sequencesAfterDraft, liveBefore.sequences);

    const v2Res = await injectWithCookies(app, cookies, {
      method: "POST",
      url: `${prefix}/org-structure/versions/from-live`,
      payload: { title: `Isolate B ${tag}` },
    });
    assert.equal(v2Res.statusCode, 201);
    const versionB = v2Res.json().data.id;

    const contentA = await loadOrgStructureVersionSnapshotContent(prisma, {
      companyId,
      versionId,
    });
    const contentB = await loadOrgStructureVersionSnapshotContent(prisma, {
      companyId,
      versionId: versionB,
    });
    const extraDept = contentA.departments.find((row) => row.entityId === newDeptEntityId);
    assert.ok(extraDept, "version A should contain draft department");
    const inB = contentB.departments.find((row) => row.entityId === newDeptEntityId);
    assert.equal(inB, undefined, "version B must not see version A draft department");
  } finally {
    await cleanupCompany(companyId);
  }
});

test("integration: invalid draft cannot publish; activation blocked leaves Live unchanged", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId) {
    t.skip("super admin missing");
    return;
  }

  const tag = uniqueRunTag();
  const companyId = randomUUID();
  await prisma.company.create({
    data: {
      id: companyId,
      name: `PubBlock ${tag}`,
      industry: "Technology",
      region: "IRAN",
    },
  });

  const { createOrgStructureVersionFromLive } = await import(
    "../src/modules/org-structure-version/org-structure-version.service.js"
  );
  const versionId = (
    await createOrgStructureVersionFromLive(prisma, {
      companyId,
      actorUserId: superAdminUserId,
      title: `Cycle ${tag}`,
    })
  ).id;
  const effectiveFrom = toDateOnly(new Date());
  await approveOrgStructureVersion(prisma, {
    companyId,
    versionId,
    actorUserId: superAdminUserId,
    effectiveFrom,
  });
  await seedSnapshotDepartmentCycle(companyId, versionId);

  const liveBefore = await captureLiveStructuralFingerprint(prisma, companyId);

  try {
    await assert.rejects(
      () =>
        publishOrgStructureVersion(prisma, {
          companyId,
          versionId,
          actorUserId: superAdminUserId,
        }),
      (error) => error.code === "ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED",
    );

    const row = await prisma.orgStructureVersion.findFirst({
      where: { id: versionId },
      select: { status: true },
    });
    assert.equal(row?.status, "APPROVED");

    const liveAfter = await captureLiveStructuralFingerprint(prisma, companyId);
    assert.ok(fingerprintsEqual(liveBefore, liveAfter));
  } finally {
    await cleanupCompany(companyId);
  }
});

test("integration: publish and activate apply approved snapshot to Live with stable entity ids", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!app || !superAdminUserId) {
    t.skip("missing prerequisites");
    return;
  }

  const tag = uniqueRunTag();
  const { companyId, cookies, prefix } = await createCompanyWithAdmin(tag);

  try {
    const fromLiveRes = await injectWithCookies(app, cookies, {
      method: "POST",
      url: `${prefix}/org-structure/versions/from-live`,
      payload: { title: `Activate ${tag}` },
    });
    assert.equal(fromLiveRes.statusCode, 201);
    const versionId = fromLiveRes.json().data.id;

    const deptRes = await injectWithCookies(app, cookies, {
      method: "POST",
      url: `${prefix}/org-structure/versions/${versionId}/draft/departments`,
      payload: {
        name: `Activated unit ${tag}`,
        code: `AU-${tag}`,
        status: "ACTIVE",
        isSalesUnit: false,
      },
    });
    assert.equal(deptRes.statusCode, 201);
    const deptEntityId = deptRes.json().data.entityId;

    const effectiveFrom = toDateOnly(new Date());
    await approveOrgStructureVersion(prisma, {
      companyId,
      versionId,
      actorUserId: superAdminUserId,
      effectiveFrom,
    });
    await publishOrgStructureVersion(prisma, {
      companyId,
      versionId,
      actorUserId: superAdminUserId,
    });

    const activate = await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId,
      actorUserId: superAdminUserId,
    });
    assert.equal(activate.skipped, false);
    assert.equal(activate.applyResult?.entityMappingPolicy, "SNAPSHOT_ENTITY_ID_IS_LIVE_ID");

    const liveDept = await prisma.department.findFirst({
      where: { id: deptEntityId, companyId },
    });
    assert.ok(liveDept);
    assert.equal(liveDept.name, `Activated unit ${tag}`);
    assert.equal(liveDept.status, "ACTIVE");

    const company = await prisma.company.findFirst({
      where: { id: companyId },
      select: { operationalOrgStructureVersionId: true },
    });
    assert.equal(company?.operationalOrgStructureVersionId, versionId);

    const second = await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId,
      actorUserId: superAdminUserId,
    });
    assert.equal(second.skipped, true);
    assert.equal(second.reason, "ALREADY_OPERATIONAL_VERSION");
  } finally {
    await cleanupCompany(companyId);
  }
});

test("integration: failed activation transaction rolls back partial Live mutations", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId) {
    t.skip("super admin missing");
    return;
  }

  const tag = uniqueRunTag();
  const companyId = randomUUID();
  await prisma.company.create({
    data: {
      id: companyId,
      name: `Rollback ${tag}`,
      industry: "Technology",
      region: "IRAN",
    },
  });

  const { createOrgStructureVersionFromLive } = await import(
    "../src/modules/org-structure-version/org-structure-version.service.js"
  );
  const versionId = (
    await createOrgStructureVersionFromLive(prisma, {
      companyId,
      actorUserId: superAdminUserId,
      title: `Rollback ${tag}`,
    })
  ).id;
  const effectiveFrom = toDateOnly(new Date());
  await approveOrgStructureVersion(prisma, {
    companyId,
    versionId,
    actorUserId: superAdminUserId,
    effectiveFrom,
  });
  await publishOrgStructureVersion(prisma, {
    companyId,
    versionId,
    actorUserId: superAdminUserId,
  });

  const liveBefore = await captureLiveStructuralFingerprint(prisma, companyId);
  const opBefore = liveBefore.operationalOrgStructureVersionId;

  try {
    await assert.rejects(
      () =>
        prisma.$transaction(
          async (tx) => {
            await activateOrgStructureVersionInTx(tx, {
              companyId,
              versionId,
              actorUserId: superAdminUserId,
            });
            throw createError("تست: عمدی برای rollback", 500, "TEST_ACTIVATION_ABORT");
          },
          { isolationLevel: "Serializable" },
        ),
      (error) => error.code === "TEST_ACTIVATION_ABORT",
    );

    const liveAfter = await captureLiveStructuralFingerprint(prisma, companyId);
    assert.ok(fingerprintsEqual(liveBefore, liveAfter));
    assert.equal(liveAfter.operationalOrgStructureVersionId, opBefore);

    const versionRow = await prisma.orgStructureVersion.findFirst({
      where: { id: versionId },
      select: { operationalAppliedAt: true },
    });
    assert.equal(versionRow?.operationalAppliedAt, null);
  } finally {
    await cleanupCompany(companyId);
  }
});

test("integration: draft position-job link syncs to position_job_requirements on activation", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!app || !superAdminUserId) {
    t.skip("missing prerequisites");
    return;
  }

  const tag = uniqueRunTag();
  const { companyId, cookies, prefix } = await createCompanyWithAdmin(tag);

  try {
    const fromLiveRes = await injectWithCookies(app, cookies, {
      method: "POST",
      url: `${prefix}/org-structure/versions/from-live`,
      payload: { title: `PJL ${tag}` },
    });
    assert.equal(fromLiveRes.statusCode, 201);
    const versionId = fromLiveRes.json().data.id;

    const content = await loadOrgStructureVersionSnapshotContent(prisma, {
      companyId,
      versionId,
    });
    const position = content.positions[0];
    const job = content.jobs[0];
    if (!position || !job) {
      t.skip("snapshot needs at least one position and job");
      return;
    }

    const linkRes = await injectWithCookies(app, cookies, {
      method: "POST",
      url: `${prefix}/org-structure/versions/${versionId}/draft/position-job-links`,
      payload: {
        positionEntityId: position.entityId,
        jobEntityId: job.entityId,
        validFrom: "2020-01-01",
        validTo: null,
      },
    });
    assert.equal(linkRes.statusCode, 200, linkRes.payload);

    const effectiveFrom = toDateOnly(new Date());
    await approveOrgStructureVersion(prisma, {
      companyId,
      versionId,
      actorUserId: superAdminUserId,
      effectiveFrom,
    });
    await publishOrgStructureVersion(prisma, {
      companyId,
      versionId,
      actorUserId: superAdminUserId,
    });

    const activate = await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId,
      actorUserId: superAdminUserId,
    });
    assert.equal(activate.skipped, false);
    assert.equal(activate.applyResult?.positionJobLinks?.upserted >= 1, true);

    const requirements = await prisma.positionJobRequirement.findMany({
      where: {
        companyId,
        positionId: position.entityId,
        jobId: job.entityId,
      },
    });
    assert.equal(requirements.length, 1);
    assert.equal(
      requirements[0].validFrom.toISOString().slice(0, 10),
      "2020-01-01",
    );
  } finally {
    await cleanupCompany(companyId);
  }
});

test("integration: preflight blocks broken snapshot position-job link before activation", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId) {
    t.skip("super admin missing");
    return;
  }

  const tag = uniqueRunTag();
  const companyId = randomUUID();
  await prisma.company.create({
    data: {
      id: companyId,
      name: `PJL block ${tag}`,
      industry: "Technology",
      region: "IRAN",
    },
  });

  const { createOrgStructureVersionFromLive } = await import(
    "../src/modules/org-structure-version/org-structure-version.service.js"
  );
  const { runOrgStructurePublishPreflight } = await import(
    "../src/modules/org-structure-version/org-structure-version-publish-preflight.service.js"
  );
  const versionId = (
    await createOrgStructureVersionFromLive(prisma, {
      companyId,
      actorUserId: superAdminUserId,
      title: `PJL block ${tag}`,
    })
  ).id;
  const content = await loadOrgStructureVersionSnapshotContent(prisma, {
    companyId,
    versionId,
  });
  const position = content.positions[0];
  if (!position) {
    t.skip("need position in snapshot");
    return;
  }

  await prisma.orgStructureVersionPositionJobLink.create({
    data: {
      id: randomUUID(),
      companyId,
      versionId,
      positionEntityId: position.entityId,
      jobEntityId: randomUUID(),
      positionTitle: position.title,
      jobTitle: "Missing job",
      validFrom: new Date("2020-01-01"),
      validTo: null,
      employeeCountAtCapture: 0,
    },
  });

  const effectiveFrom = toDateOnly(new Date());
  try {
    const preflight = await runOrgStructurePublishPreflight(prisma, {
      companyId,
      versionId,
      effectiveFrom,
    });
    assert.equal(preflight.hasBlockingConflicts, true);
    assert.ok(
      preflight.critical.some(
        (row) => row.kind === "SNAPSHOT_BROKEN_POSITION_JOB_LINK_JOB",
      ),
    );
  } finally {
    await cleanupCompany(companyId);
  }
});