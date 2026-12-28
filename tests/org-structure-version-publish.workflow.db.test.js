import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  applyGoalAlignmentConstraints,
  ensureJwtSecrets,
  ensureSuperAdminSeedVars,
  skipWithoutDatabase,
  uniqueRunTag,
} from "./helpers/matrix-db-harness.js";
import { toDateOnly } from "../src/modules/profile-resolution/assignment-resolution.js";
import { createOrgStructureVersionFromLive } from "../src/modules/org-structure-version/org-structure-version.service.js";
import {
  approveOrgStructureVersion,
  publishOrgStructureVersion,
} from "../src/modules/org-structure-version/org-structure-version-workflow.service.js";
import { activateOrgStructureVersionOperational } from "../src/modules/org-structure-version/org-structure-version-activate.service.js";

/** @type {import('@prisma/client').PrismaClient | undefined} */
let prisma;

/** @type {string | undefined} */
let superAdminUserId;

before(async (t) => {
  if (skipWithoutDatabase(t)) return;
  ensureJwtSecrets();
  if (!ensureSuperAdminSeedVars(t)) return;
  await applyGoalAlignmentConstraints();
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

const createBareCompany = async (tag) => {
  const companyId = randomUUID();
  await prisma.company.create({
    data: {
      id: companyId,
      name: `PubPF ${tag}`,
      industry: "Technology",
      region: "IRAN",
    },
  });
  return companyId;
};

const createVersionFromLive = async (companyId, actorUserId, title) =>
  (
    await createOrgStructureVersionFromLive(prisma, {
      companyId,
      actorUserId,
      title,
    })
  ).id;

const approveOnly = async (companyId, versionId, actorUserId, effectiveFrom) => {
  await approveOrgStructureVersion(prisma, {
    companyId,
    versionId,
    actorUserId,
    effectiveFrom,
  });
};

/** دو واحد مصنوعی در Snapshot با چرخه والد — برای تست blocking preflight */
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

test("publish supersedes prior official version but keeps operational pointer", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId) {
    t.skip("super admin user not found");
    return;
  }

  const tag = uniqueRunTag();
  const companyId = await createBareCompany(tag);
  const v1From = "2024-01-01";
  const v2From = "2025-06-01";

  const v1Id = await createVersionFromLive(companyId, superAdminUserId, `V1 ${tag}`);
  await approveOnly(companyId, v1Id, superAdminUserId, v1From);
  await publishOrgStructureVersion(prisma, {
    companyId,
    versionId: v1Id,
    actorUserId: superAdminUserId,
  });
  await activateOrgStructureVersionOperational(prisma, {
    companyId,
    versionId: v1Id,
    actorUserId: superAdminUserId,
  });

  const v2Id = await createVersionFromLive(companyId, superAdminUserId, `V2 ${tag}`);
  await approveOnly(companyId, v2Id, superAdminUserId, v2From);
  const pub2 = await publishOrgStructureVersion(prisma, {
    companyId,
    versionId: v2Id,
    actorUserId: superAdminUserId,
  });

  try {
    assert.equal(pub2.supersededVersions?.length, 1);
    assert.equal(pub2.supersededVersions[0].id, v1Id);

    const [v1, v2, company] = await Promise.all([
      prisma.orgStructureVersion.findFirst({ where: { id: v1Id } }),
      prisma.orgStructureVersion.findFirst({ where: { id: v2Id } }),
      prisma.company.findFirst({
        where: { id: companyId },
        select: {
          publishedOrgStructureVersionId: true,
          operationalOrgStructureVersionId: true,
        },
      }),
    ]);
    assert.equal(v1?.status, "SUPERSEDED");
    assert.equal(toDateOnly(v1?.validTo), v2From);
    assert.equal(v2?.status, "PUBLISHED");
    assert.equal(company?.publishedOrgStructureVersionId, v2Id);
    assert.equal(company?.operationalOrgStructureVersionId, v1Id);

    await assert.rejects(
      () =>
        publishOrgStructureVersion(prisma, {
          companyId,
          versionId: v1Id,
          actorUserId: superAdminUserId,
        }),
      (error) => error.code === "ORG_STRUCTURE_VERSION_ALREADY_SUPERSEDED",
    );

    await activateOrgStructureVersionOperational(prisma, {
      companyId,
      versionId: v2Id,
      actorUserId: superAdminUserId,
    });
    const companyAfter = await prisma.company.findFirst({
      where: { id: companyId },
      select: { operationalOrgStructureVersionId: true },
    });
    assert.equal(companyAfter?.operationalOrgStructureVersionId, v2Id);
  } finally {
    await prisma.orgStructureVersionStatusHistory.deleteMany({ where: { companyId } });
    await prisma.orgStructureVersion.deleteMany({ where: { companyId } });
    await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  }
});

test("publish succeeds with backend preflight and duplicate publish is idempotent", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId) {
    t.skip("super admin user not found");
    return;
  }

  const tag = uniqueRunTag();
  const companyId = await createBareCompany(tag);
  const effectiveFrom = toDateOnly(new Date());
  const versionId = await createVersionFromLive(companyId, superAdminUserId, `OK ${tag}`);
  await approveOnly(companyId, versionId, superAdminUserId, effectiveFrom);

  try {
    const published = await publishOrgStructureVersion(prisma, {
      companyId,
      versionId,
      actorUserId: superAdminUserId,
    });
    assert.equal(published.status, "PUBLISHED");
    assert.ok(published.publishPreflight);
    assert.equal(published.publishPreflight.preflightPhase, "PUBLISH");
    assert.equal(published.publishPreflight.hasBlockingConflicts, false);
    assert.ok(Array.isArray(published.publishPreflight.warnings));

    const again = await publishOrgStructureVersion(prisma, {
      companyId,
      versionId,
      actorUserId: superAdminUserId,
    });
    assert.equal(again.publishSkipped, true);
    assert.equal(again.reason, "ALREADY_PUBLISHED");
  } finally {
    await prisma.orgStructureVersionStatusHistory.deleteMany({ where: { companyId } });
    await prisma.orgStructureVersion.deleteMany({ where: { companyId } });
    await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  }
});

test("publish blocked when snapshot has department hierarchy cycle (preflight)", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId) {
    t.skip("super admin user not found");
    return;
  }

  const tag = uniqueRunTag();
  const companyId = await createBareCompany(tag);
  const effectiveFrom = toDateOnly(new Date());
  const versionId = await createVersionFromLive(companyId, superAdminUserId, `Block ${tag}`);
  await seedSnapshotDepartmentCycle(companyId, versionId);
  await approveOnly(companyId, versionId, superAdminUserId, effectiveFrom);

  try {
    await assert.rejects(
      () =>
        publishOrgStructureVersion(prisma, {
          companyId,
          versionId,
          actorUserId: superAdminUserId,
        }),
      (error) => {
        assert.equal(error.code, "ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED");
        assert.equal(error.statusCode, 409);
        assert.ok(error.details?.critical?.length > 0);
        return true;
      },
    );

    const row = await prisma.orgStructureVersion.findFirst({
      where: { id: versionId },
      select: { status: true },
    });
    assert.equal(row?.status, "APPROVED");
  } finally {
    await prisma.orgStructureVersionStatusHistory.deleteMany({ where: { companyId } });
    await prisma.orgStructureVersion.deleteMany({ where: { companyId } });
    await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  }
});

test("publish re-runs preflight inside transaction (stale advisory preflight)", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId) {
    t.skip("super admin user not found");
    return;
  }

  const { getOrgStructurePublishPreflight } = await import(
    "../src/modules/org-structure-version/org-structure-version-publish-preflight.service.js"
  );

  const tag = uniqueRunTag();
  const companyId = await createBareCompany(tag);
  const effectiveFrom = toDateOnly(new Date());
  const versionId = await createVersionFromLive(companyId, superAdminUserId, `Stale ${tag}`);
  await approveOnly(companyId, versionId, superAdminUserId, effectiveFrom);

  const advisory = await getOrgStructurePublishPreflight(prisma, {
    companyId,
    versionId,
    actorUserId: superAdminUserId,
  });
  assert.equal(advisory.hasBlockingConflicts, false);

  await seedSnapshotDepartmentCycle(companyId, versionId);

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
  } finally {
    await prisma.orgStructureVersionStatusHistory.deleteMany({ where: { companyId } });
    await prisma.orgStructureVersion.deleteMany({ where: { companyId } });
    await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  }
});

test("activate after publish runs fresh preflight and can block on new conflict", async (t) => {
  if (skipWithoutDatabase(t)) return;
  if (!superAdminUserId) {
    t.skip("super admin user not found");
    return;
  }

  const tag = uniqueRunTag();
  const companyId = await createBareCompany(tag);
  const effectiveFrom = toDateOnly(new Date());
  const versionId = await createVersionFromLive(companyId, superAdminUserId, `Act ${tag}`);
  await approveOnly(companyId, versionId, superAdminUserId, effectiveFrom);

  await publishOrgStructureVersion(prisma, {
    companyId,
    versionId,
    actorUserId: superAdminUserId,
  });

  await seedSnapshotDepartmentCycle(companyId, versionId);

  try {
    const companyBefore = await prisma.company.findFirst({
      where: { id: companyId },
      select: { operationalOrgStructureVersionId: true },
    });

    await assert.rejects(
      () =>
        activateOrgStructureVersionOperational(prisma, {
          companyId,
          versionId,
          actorUserId: superAdminUserId,
        }),
      (error) => {
        assert.equal(error.code, "ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED");
        assert.equal(error.statusCode, 409);
        assert.match(error.message, /تعارض|بحرانی/);
        return true;
      },
    );

    const companyAfter = await prisma.company.findFirst({
      where: { id: companyId },
      select: { operationalOrgStructureVersionId: true },
    });
    assert.equal(
      companyAfter?.operationalOrgStructureVersionId,
      companyBefore?.operationalOrgStructureVersionId,
    );
  } finally {
    await prisma.orgStructureVersionStatusHistory.deleteMany({ where: { companyId } });
    await prisma.orgStructureVersion.deleteMany({ where: { companyId } });
    await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  }
});