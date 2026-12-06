import assert from "node:assert/strict";
import { test } from "node:test";
import { applyGoalAlignmentConstraints } from "./helpers/matrix-db-harness.js";

test("goal_alignments_prevent_cycle trigger exists (requires database_constraints parity)", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is not set");
    return;
  }

  await applyGoalAlignmentConstraints();

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();

  try {
    const trigger = await prisma.$queryRaw`
      SELECT 1 FROM pg_trigger WHERE tgname = 'goal_alignments_prevent_cycle'
    `;
    assert.equal(
      Array.isArray(trigger) && trigger.length > 0,
      true,
      "missing goal_alignments_prevent_cycle — run scripts/apply-goal-alignment-db-constraints.js",
    );
  } finally {
    await prisma.$disconnect();
  }
});

test("goal_alignments trigger rejects transitive alignment cycle on insert", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is not set");
    return;
  }

  await applyGoalAlignmentConstraints();

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();

  try {
    const user = await prisma.user.findFirst({ select: { id: true } });
    if (!user) {
      t.skip("no user in database — run seed.js");
      return;
    }

    const company = await prisma.company.create({
      data: {
        name: `Goal cycle probe ${Date.now()}`,
        industry: "Test",
        region: "IRAN",
        isActive: true,
      },
    });

    const profile = await prisma.entityProfile.create({
      data: {
        companyId: company.id,
        scope: "COMPANY",
        version: 1,
        status: "DRAFT",
        createdById: user.id,
      },
    });

    const makeDef = async (title) =>
      prisma.performanceGoalDefinition.create({
        data: {
          companyId: company.id,
          profileId: profile.id,
          title,
          source: "MANAGER",
          status: "ACTIVE",
          createdById: user.id,
        },
      });

    const defA = await makeDef("A");
    const defB = await makeDef("B");
    const defC = await makeDef("C");

    await prisma.goalAlignment.create({
      data: {
        companyId: company.id,
        fromDefinitionId: defB.id,
        toDefinitionId: defA.id,
        alignmentType: "VERTICAL",
        createdById: user.id,
      },
    });
    await prisma.goalAlignment.create({
      data: {
        companyId: company.id,
        fromDefinitionId: defC.id,
        toDefinitionId: defB.id,
        alignmentType: "VERTICAL",
        createdById: user.id,
      },
    });

    await assert.rejects(
      () =>
        prisma.goalAlignment.create({
          data: {
            companyId: company.id,
            fromDefinitionId: defA.id,
            toDefinitionId: defC.id,
            alignmentType: "VERTICAL",
            createdById: user.id,
          },
        }),
      (error) =>
        String(error?.message ?? "").includes("goal alignment cycle detected"),
      "expected cycle rejection from prevent_goal_alignment_cycle trigger",
    );

    await prisma.company
      .delete({ where: { id: company.id } })
      .catch(() => {
        /* probe data may remain if FK graph blocks delete */
      });
  } finally {
    await prisma.$disconnect();
  }
});

test("goal_alignments_distinct_ends_check exists", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is not set");
    return;
  }

  await applyGoalAlignmentConstraints();

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();

  try {
    const rows = await prisma.$queryRaw`
      SELECT conname
      FROM pg_constraint
      WHERE conname = 'goal_alignments_distinct_ends_check'
    `;
    assert.equal(rows.length, 1);
  } finally {
    await prisma.$disconnect();
  }
});

test("performance goals cannot be attached to AI-owned profiles", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is not set");
    return;
  }

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();
  let profileId;

  try {
    const company = await prisma.company.findFirst({ select: { id: true } });
    const user = await prisma.user.findFirst({ select: { id: true } });
    if (!company || !user) {
      t.skip("seed data missing company or user");
      return;
    }

    const latestVersion = await prisma.entityProfile.aggregate({
      where: {
        companyId: company.id,
        scope: "COMPANY",
        contentSource: "AI",
      },
      _max: { version: true },
    });
    const profile = await prisma.entityProfile.create({
      data: {
        companyId: company.id,
        scope: "COMPANY",
        contentSource: "AI",
        version: (latestVersion._max.version ?? 0) + 1,
        status: "DRAFT",
        createdById: user.id,
      },
      select: { id: true },
    });
    profileId = profile.id;

    await assert.rejects(
      () =>
        prisma.performanceGoalDefinition.create({
          data: {
            companyId: company.id,
            profileId: profile.id,
            title: "AI profile guard probe",
            source: "MANAGER",
            createdById: user.id,
          },
        }),
      (error) =>
        String(error?.message ?? "").includes(
          "performance goal must belong to a manager-owned profile",
        ),
    );
  } finally {
    if (profileId) {
      await prisma.performanceGoalDefinition.deleteMany({
        where: { profileId },
      });
      await prisma.entityProfile.delete({ where: { id: profileId } });
    }
    await prisma.$disconnect();
  }
});