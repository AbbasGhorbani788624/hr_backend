/**
 * Same-day temporal activation — integration coverage (Phase 4).
 * Requires DATABASE_URL and super-admin seed (not run in CI by default).
 *
 * Uses one company per test file section to stay under auth login rate limit (5/min).
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createError } from "../src/errors/error.js";
import { parseDate } from "../src/utils/dates.js";
import { calendarTodayIso } from "../src/utils/dates.js";
import { toDateOnly } from "../src/modules/profile-resolution/assignment-resolution.js";
import {
  applyGoalAlignmentConstraints,
  ensureJwtSecrets,
  ensureSuperAdminSeedVars,
  skipWithoutDatabase,
  uniqueRunTag,
} from "./helpers/matrix-db-harness.js";
import {
  bindOrgStructureHarnessApp,
  cleanupCompany,
  createCompanyWithAdmin,
  createDraftFromLive,
  patchDraftDepartment,
  patchDraftPosition,
  seedIsolatedLiveTriad,
} from "./helpers/org-structure-company-harness.js";
import {
  captureLiveStructuralFingerprint,
  fingerprintsEqual,
} from "./helpers/org-structure-live-fingerprint.js";
import {
  approveOrgStructureVersion,
  publishOrgStructureVersion,
} from "../src/modules/org-structure-version/org-structure-version-workflow.service.js";
import {
  activateOrgStructureVersionInTx,
  activateOrgStructureVersionOperational,
  reapplyOrgStructureVersionOperational,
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

const approvePublish = async (companyId, versionId) => {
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
};

const openDepartmentIntervalCount = async (companyId, departmentId) => {
  const rows = await prisma.departmentStructureInterval.findMany({
    where: { companyId, departmentId, validTo: null },
  });
  return rows.length;
};

const todayIso = () => calendarTodayIso();

const seedTriadToday = (cookies, prefix, tag) =>
  seedIsolatedLiveTriad(cookies, prefix, tag, {
    structuralEffectiveFrom: todayIso(),
  });

test("same-day activation suite (single company, one admin login)", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!prisma || !superAdminUserId) {
    t.skip("missing prisma or super admin");
    return;
  }

  const tag = uniqueRunTag();
  const { companyId, cookies, prefix } = await createCompanyWithAdmin(tag);
  const { departmentId, positionId } = await seedTriadToday(cookies, prefix, tag);

  try {
    const v1 = await createDraftFromLive(cookies, prefix, `SD v1 ${tag}`);
    await patchDraftDepartment(cookies, prefix, v1, departmentId, {
      managerPositionEntityId: positionId,
    });
    await approvePublish(companyId, v1);
    const act1 = await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId: v1,
      actorUserId: superAdminUserId,
    });
    assert.equal(act1.skipped, false);
    assert.equal(act1.structuralEffectiveFrom, todayIso());
    assert.ok(
      act1.applyResult?.assignments?.skipped === true || act1.applyResult?.assignments != null,
    );

    const intervalAfterV1 = await prisma.departmentStructureInterval.findFirst({
      where: { companyId, departmentId, validTo: null },
    });
    assert.ok(intervalAfterV1);
    assert.equal(toDateOnly(intervalAfterV1.validFrom), todayIso());
    assert.equal(intervalAfterV1.managerPositionId, positionId);
    assert.equal(await openDepartmentIntervalCount(companyId, departmentId), 1);

    const v2 = await createDraftFromLive(cookies, prefix, `SD v2 ${tag}`);
    const patchDept = await patchDraftDepartment(cookies, prefix, v2, departmentId, {
      name: `Unit renamed ${tag}`,
      managerPositionEntityId: positionId,
    });
    assert.equal(patchDept.statusCode, 200, patchDept.payload);
    await approvePublish(companyId, v2);

    const act2 = await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId: v2,
      actorUserId: superAdminUserId,
    });
    assert.equal(act2.skipped, false);

    const intervalAfterV2 = await prisma.departmentStructureInterval.findFirst({
      where: { companyId, departmentId, validTo: null },
    });
    assert.equal(intervalAfterV2?.id, intervalAfterV1?.id, "same-day unit change should update row");
    assert.equal(toDateOnly(intervalAfterV2?.validFrom), todayIso());

    const v3 = await createDraftFromLive(cookies, prefix, `SD v3 ${tag}`);
    const patchPos = await patchDraftPosition(cookies, prefix, v3, positionId, {
      title: `Position renamed ${tag}`,
    });
    assert.equal(patchPos.statusCode, 200, patchPos.payload);
    await approvePublish(companyId, v3);

    const posIntervalBefore = await prisma.positionStructureInterval.findFirst({
      where: { companyId, positionId, validTo: null },
    });

    const act3 = await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId: v3,
      actorUserId: superAdminUserId,
    });
    assert.equal(act3.skipped, false);

    const posIntervalAfter = await prisma.positionStructureInterval.findFirst({
      where: { companyId, positionId, validTo: null },
    });
    assert.equal(posIntervalAfter?.id, posIntervalBefore?.id);

    const reapplied = await reapplyOrgStructureVersionOperational(prisma, {
      companyId,
      versionId: v3,
      actorUserId: superAdminUserId,
    });
    assert.equal(reapplied.skipped, false);
    assert.equal(reapplied.operationType, "REAPPLY");

    const second = await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId: v3,
      actorUserId: superAdminUserId,
    });
    assert.equal(second.skipped, true);
    assert.equal(second.reason, "ALREADY_OPERATIONAL_VERSION");

    const v4 = await createDraftFromLive(cookies, prefix, `SD facet add ${tag}`);
    const addCond = await patchDraftPosition(cookies, prefix, v4, positionId, {
      conditions: [
        {
          conditionType: "EXPERIENCE",
          title: `Cond ${tag}`,
          isMandatory: true,
        },
      ],
    });
    assert.equal(addCond.statusCode, 200, addCond.payload);
    await approvePublish(companyId, v4);
    await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId: v4,
      actorUserId: superAdminUserId,
    });

    const condition = await prisma.positionCondition.findFirst({ where: { positionId } });
    assert.ok(condition);

    const v5 = await createDraftFromLive(cookies, prefix, `SD facet rm ${tag}`);
    const rmCond = await patchDraftPosition(cookies, prefix, v5, positionId, {
      conditions: [],
    });
    assert.equal(rmCond.statusCode, 200, rmCond.payload);
    await approvePublish(companyId, v5);
    await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId: v5,
      actorUserId: superAdminUserId,
    });

    const condInterval = await prisma.positionConditionInterval.findFirst({
      where: { companyId, conditionId: condition.id },
      orderBy: { validFrom: "desc" },
    });
    assert.ok(condInterval);
    assert.equal(toDateOnly(condInterval.validTo), todayIso());

    const company = await prisma.company.findFirst({
      where: { id: companyId },
      select: { operationalOrgStructureVersionId: true },
    });
    assert.equal(company?.operationalOrgStructureVersionId, v5);
  } finally {
    await cleanupCompany(prisma, companyId);
  }
});

test("next structural day: prior interval closed and new row opened when validFrom is before today", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!prisma || !superAdminUserId) {
    t.skip("missing prisma or super admin");
    return;
  }

  const tag = uniqueRunTag();
  const { companyId, cookies, prefix } = await createCompanyWithAdmin(tag);
  const { departmentId } = await seedIsolatedLiveTriad(cookies, prefix, tag);

  try {
    const v1 = await createDraftFromLive(cookies, prefix, `Prior ${tag}`);
    await approvePublish(companyId, v1);
    await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId: v1,
      actorUserId: superAdminUserId,
    });

    const past = parseDate("2020-06-01");
    await prisma.departmentStructureInterval.updateMany({
      where: { companyId, departmentId, validTo: null },
      data: { validFrom: past },
    });

    const v2 = await createDraftFromLive(cookies, prefix, `Prior v2 ${tag}`);
    await patchDraftDepartment(cookies, prefix, v2, departmentId, {
      name: `Unit past rollover ${tag}`,
    });
    await approvePublish(companyId, v2);
    await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId: v2,
      actorUserId: superAdminUserId,
    });

    const openRows = await prisma.departmentStructureInterval.findMany({
      where: { companyId, departmentId, validTo: null },
    });
    assert.equal(openRows.length, 1);
    assert.equal(toDateOnly(openRows[0].validFrom), todayIso());

    const closed = await prisma.departmentStructureInterval.findMany({
      where: { companyId, departmentId, validTo: { not: null } },
    });
    assert.ok(closed.length >= 1);
    assert.equal(toDateOnly(closed[0].validTo), todayIso());
  } finally {
    await cleanupCompany(prisma, companyId);
  }
});

test("failed activation rolls back partial interval mutations", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!prisma || !superAdminUserId) {
    t.skip("missing prisma or super admin");
    return;
  }

  const tag = uniqueRunTag();
  const { companyId, cookies, prefix } = await createCompanyWithAdmin(tag);
  await seedTriadToday(cookies, prefix, tag);

  try {
    const v1 = await createDraftFromLive(cookies, prefix, `Rollback ${tag}`);
    await approvePublish(companyId, v1);

    const liveBefore = await captureLiveStructuralFingerprint(prisma, companyId);

    await assert.rejects(
      () =>
        prisma.$transaction(
          async (tx) => {
            await activateOrgStructureVersionInTx(tx, {
              companyId,
              versionId: v1,
              actorUserId: superAdminUserId,
            });
            throw createError("تست: عمدی", 500, "TEST_SAME_DAY_ABORT");
          },
          { isolationLevel: "Serializable" },
        ),
      (error) => error.code === "TEST_SAME_DAY_ABORT",
    );

    const liveAfter = await captureLiveStructuralFingerprint(prisma, companyId);
    assert.ok(fingerprintsEqual(liveBefore, liveAfter));
  } finally {
    await cleanupCompany(prisma, companyId);
  }
});