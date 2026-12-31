/**
 * Phase 6 — یکپارچگی غیرفعال‌سازی Draft در برابر Live (نیازمند DATABASE_URL).
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, test, describe } from "node:test";
import {
  applyGoalAlignmentConstraints,
  ensureJwtSecrets,
  ensureSuperAdminSeedVars,
  injectWithCookies,
  skipWithoutDatabase,
  uniqueRunTag,
} from "./helpers/matrix-db-harness.js";
import {
  bindOrgStructureHarnessApp,
  cleanupCompany,
  createCompanyWithAdmin,
  createDraftFromLive,
  patchDraftDepartment,
  patchDraftJob,
  patchDraftPosition,
  seedIsolatedLiveTriad,
} from "./helpers/org-structure-company-harness.js";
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
import { activateOrgStructureVersionOperational } from "../src/modules/org-structure-version/org-structure-version-activate.service.js";
import { getOrgStructurePublishPreflight } from "../src/modules/org-structure-version/org-structure-version-publish-preflight.service.js";

/** @type {import('fastify').FastifyInstance | undefined} */
let app;

/** @type {import('@prisma/client').PrismaClient | undefined} */
let prisma;

/** @type {string | undefined} */
let superAdminUserId;

const LIVE_DEACTIVATE_ACTIONS = [
  "DEPARTMENT_DEACTIVATED",
  "JOB_DEACTIVATED",
  "POSITION_DEACTIVATED",
];

before(async (t) => {
  if (skipWithoutDatabase(t)) return;
  ensureJwtSecrets();
  if (!ensureSuperAdminSeedVars(t)) return;
  await applyGoalAlignmentConstraints();
  const appModule = await import("../src/app.js");
  app = appModule.default;
  bindOrgStructureHarnessApp(app);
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

const assertLiveStatuses = async (companyId, ids, expected) => {
  const [dept, job, pos] = await Promise.all([
    prisma.department.findFirst({ where: { id: ids.departmentId, companyId } }),
    prisma.job.findFirst({ where: { id: ids.jobId, companyId } }),
    prisma.position.findFirst({ where: { id: ids.positionId, companyId } }),
  ]);
  assert.equal(dept?.status, expected, "live department status");
  assert.equal(job?.status, expected, "live job status");
  assert.equal(pos?.status, expected, "live position status");
};

const assertSnapshotStatuses = async (companyId, versionId, ids, expected) => {
  const content = await loadOrgStructureVersionSnapshotContent(prisma, {
    companyId,
    versionId,
  });
  const dept = content.departments.find((row) => row.entityId === ids.departmentId);
  const job = content.jobs.find((row) => row.entityId === ids.jobId);
  const pos = content.positions.find((row) => row.entityId === ids.positionId);
  assert.ok(dept, "snapshot department");
  assert.ok(job, "snapshot job");
  assert.ok(pos, "snapshot position");
  assert.equal(dept.status, expected);
  assert.equal(job.status, expected);
  assert.equal(pos.status, expected);
};

const deactivateTriadInDraft = async (cookies, prefix, versionId, ids) => {
  assertOk(await patchDraftJob(cookies, prefix, versionId, ids.jobId, { status: "INACTIVE" }));
  assertOk(
    await patchDraftPosition(cookies, prefix, versionId, ids.positionId, {
      status: "INACTIVE",
    }),
  );
  assertOk(
    await patchDraftDepartment(cookies, prefix, versionId, ids.departmentId, {
      status: "INACTIVE",
    }),
  );
};

const assertOk = (response, label) => {
  assert.ok(
    response.statusCode >= 200 && response.statusCode < 300,
    `${label}: HTTP ${response.statusCode} — ${response.payload}`,
  );
};

const countLiveStructuralAudit = async (companyId, entityIds) =>
  prisma.auditLog.count({
    where: {
      companyId,
      action: { in: LIVE_DEACTIVATE_ACTIONS },
      entityId: { in: [entityIds.departmentId, entityIds.jobId, entityIds.positionId] },
    },
  });

const countStructuralIntervals = async (companyId, ids) => {
  const [dept, job, pos] = await Promise.all([
    prisma.departmentStructureInterval.count({
      where: { companyId, departmentId: ids.departmentId },
    }),
    prisma.jobStructureInterval.count({ where: { companyId, jobId: ids.jobId } }),
    prisma.positionStructureInterval.count({
      where: { companyId, positionId: ids.positionId },
    }),
  ]);
  return { dept, job, pos };
};

describe("draft deactivation integrity", { concurrency: 1 }, () => {
test("Test A — draft deactivate triad leaves Live ACTIVE", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId) {
    t.skip("super admin missing");
    return;
  }

  const tag = uniqueRunTag();
  const { companyId, cookies, prefix } = await createCompanyWithAdmin(tag);

  try {
    const ids = await seedIsolatedLiveTriad(cookies, prefix, tag);
    const liveBefore = await captureLiveStructuralFingerprint(prisma, companyId);
    const intervalsBefore = await countStructuralIntervals(companyId, ids);
    const auditBefore = await countLiveStructuralAudit(companyId, ids);

    const versionId = await createDraftFromLive(cookies, prefix, `Draft A ${tag}`);
    await deactivateTriadInDraft(cookies, prefix, versionId, ids);

    await assertLiveStatuses(companyId, ids, "ACTIVE");
    await assertSnapshotStatuses(companyId, versionId, ids, "INACTIVE");

    const liveAfter = await captureLiveStructuralFingerprint(prisma, companyId);
    assert.ok(fingerprintsEqual(liveBefore, liveAfter));

    const intervalsAfter = await countStructuralIntervals(companyId, ids);
    assert.deepEqual(intervalsAfter, intervalsBefore);

    const auditAfter = await countLiveStructuralAudit(companyId, ids);
    assert.equal(auditAfter, auditBefore);
  } finally {
    await cleanupCompany(prisma, companyId);
  }
});

test("Test B — live assignment blocks draft deactivate; Live unchanged", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId) {
    t.skip("super admin missing");
    return;
  }

  const tag = uniqueRunTag();
  const { companyId, cookies, prefix, adminPassword } = await createCompanyWithAdmin(tag);

  try {
    const ids = await seedIsolatedLiveTriad(cookies, prefix, tag);

    const workerUsername = `wrk_${tag}`;
    const empRes = await injectWithCookies(app, cookies, {
      method: "POST",
      url: `${prefix}/employees`,
      payload: {
        person: { firstName: "کار", lastName: "مند" },
        user: {
          username: workerUsername,
          email: `${workerUsername}@example.com`,
          password: adminPassword,
        },
        organizationAssignment: {
          jobId: ids.jobId,
          positionId: ids.positionId,
          workDepartmentId: ids.departmentId,
          startDate: "2024-01-01",
        },
      },
    });
    assert.equal(empRes.statusCode, 201, empRes.payload);

    const liveAssignBefore = await prisma.employeePositionAssignment.count({
      where: {
        companyId,
        positionId: ids.positionId,
        status: "ACTIVE",
        deletedAt: null,
      },
    });
    assert.ok(liveAssignBefore >= 1);

    const versionId = await createDraftFromLive(cookies, prefix, `Draft B ${tag}`);

    const posPatch = await patchDraftPosition(cookies, prefix, versionId, ids.positionId, {
      status: "INACTIVE",
    });
    assert.equal(posPatch.statusCode, 409, posPatch.payload);
    assert.equal(posPatch.json().code, "POSITION_HAS_ACTIVE_DEPENDENCIES");

    const jobPatch = await patchDraftJob(cookies, prefix, versionId, ids.jobId, {
      status: "INACTIVE",
    });
    assert.equal(jobPatch.statusCode, 409, jobPatch.payload);
    assert.equal(jobPatch.json().code, "JOB_HAS_ACTIVE_DEPENDENCIES");

    await assertLiveStatuses(companyId, ids, "ACTIVE");
    await assertSnapshotStatuses(companyId, versionId, ids, "ACTIVE");

    const liveAssignAfter = await prisma.employeePositionAssignment.count({
      where: {
        companyId,
        positionId: ids.positionId,
        status: "ACTIVE",
        deletedAt: null,
      },
    });
    assert.equal(liveAssignAfter, liveAssignBefore);
  } finally {
    await cleanupCompany(prisma, companyId);
  }
});

test("Test C — publish applies INACTIVE snapshot; preflight blocks inconsistent assignment", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId) {
    t.skip("super admin missing");
    return;
  }

  const tag = uniqueRunTag();
  const { companyId, cookies, prefix } = await createCompanyWithAdmin(tag);

  try {
    const ids = await seedIsolatedLiveTriad(cookies, prefix, `${tag}-pub-ok`);
    const versionOk = await createDraftFromLive(cookies, prefix, `Publish OK ${tag}`);
    await deactivateTriadInDraft(cookies, prefix, versionOk, ids);

    const effectiveFrom = toDateOnly(new Date());
    await approveOrgStructureVersion(prisma, {
      companyId,
      versionId: versionOk,
      actorUserId: superAdminUserId,
      effectiveFrom,
    });

    const preflightOk = await getOrgStructurePublishPreflight(prisma, {
      companyId,
      versionId: versionOk,
      actorUserId: superAdminUserId,
    });
    assert.equal(preflightOk.hasBlockingConflicts, false, JSON.stringify(preflightOk.critical));

    await publishOrgStructureVersion(prisma, {
      companyId,
      versionId: versionOk,
      actorUserId: superAdminUserId,
    });
    await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId: versionOk,
      actorUserId: superAdminUserId,
    });

    await assertLiveStatuses(companyId, ids, "INACTIVE");

    const intervals = await countStructuralIntervals(companyId, ids);
    assert.ok(intervals.dept >= 1 && intervals.job >= 1 && intervals.pos >= 1);

    const idsBad = await seedIsolatedLiveTriad(cookies, prefix, `${tag}-pub-block`);
    const workerUsername = `blk_${tag}`;
    const empRes = await injectWithCookies(app, cookies, {
      method: "POST",
      url: `${prefix}/employees`,
      payload: {
        person: { firstName: "B", lastName: "L" },
        user: {
          username: workerUsername,
          email: `${workerUsername}@example.com`,
          password: "Passw0rd!",
        },
        organizationAssignment: {
          jobId: idsBad.jobId,
          positionId: idsBad.positionId,
          workDepartmentId: idsBad.departmentId,
          startDate: "2024-01-01",
        },
      },
    });
    assert.equal(empRes.statusCode, 201, empRes.payload);

    const versionBad = await createDraftFromLive(cookies, prefix, `Publish block ${tag}`);
    const snapPos = await prisma.orgStructureVersionPosition.findFirst({
      where: {
        versionId: versionBad,
        companyId,
        entityId: idsBad.positionId,
      },
    });
    assert.ok(snapPos);
    await prisma.orgStructureVersionPosition.update({
      where: { id: snapPos.id },
      data: { status: "INACTIVE" },
    });

    await approveOrgStructureVersion(prisma, {
      companyId,
      versionId: versionBad,
      actorUserId: superAdminUserId,
      effectiveFrom,
    });

    const preflightBad = await getOrgStructurePublishPreflight(prisma, {
      companyId,
      versionId: versionBad,
      actorUserId: superAdminUserId,
    });
    assert.equal(preflightBad.hasBlockingConflicts, true);
    assert.ok(
      preflightBad.critical.some(
        (row) =>
          row.kind === "POSITION_ASSIGNMENT_ON_INACTIVE_SNAPSHOT" ||
          row.kind === "JOB_ASSIGNMENT_ON_INACTIVE_SNAPSHOT",
      ),
    );

    await assert.rejects(
      () =>
        publishOrgStructureVersion(prisma, {
          companyId,
          versionId: versionBad,
          actorUserId: superAdminUserId,
        }),
      (error) => error.code === "ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED",
    );

    await assertLiveStatuses(companyId, idsBad, "ACTIVE");
  } finally {
    await cleanupCompany(prisma, companyId);
  }
});

test("Test D — draft ops skip Live temporal audit; post-activate history updates", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId) {
    t.skip("super admin missing");
    return;
  }

  const tag = uniqueRunTag();
  const { companyId, cookies, prefix } = await createCompanyWithAdmin(tag);

  try {
    const ids = await seedIsolatedLiveTriad(cookies, prefix, tag);
    const intervalsBefore = await countStructuralIntervals(companyId, ids);
    const auditBefore = await countLiveStructuralAudit(companyId, ids);

    const versionId = await createDraftFromLive(cookies, prefix, `Draft D ${tag}`);
    await deactivateTriadInDraft(cookies, prefix, versionId, ids);

    const intervalsMid = await countStructuralIntervals(companyId, ids);
    assert.deepEqual(intervalsMid, intervalsBefore);
    assert.equal(await countLiveStructuralAudit(companyId, ids), auditBefore);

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
    await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId,
      actorUserId: superAdminUserId,
    });

    const intervalsAfter = await countStructuralIntervals(companyId, ids);
    assert.ok(
      intervalsAfter.dept > intervalsBefore.dept ||
        intervalsAfter.job > intervalsBefore.job ||
        intervalsAfter.pos > intervalsBefore.pos,
      "expected new structure intervals after operational activation",
    );

    const latestDeptInterval = await prisma.departmentStructureInterval.findFirst({
      where: { companyId, departmentId: ids.departmentId },
      orderBy: { validFrom: "desc" },
    });
    assert.equal(latestDeptInterval?.status, "INACTIVE");
  } finally {
    await cleanupCompany(prisma, companyId);
  }
});
});