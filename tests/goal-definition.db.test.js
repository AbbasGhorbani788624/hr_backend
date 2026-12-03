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
          source: "ADMIN",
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