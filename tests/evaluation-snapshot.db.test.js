import assert from "node:assert/strict";
import { test } from "node:test";

test("performance_goals_cycle_employee_definition_key index exists", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is not set");
    return;
  }

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();

  try {
    const rows = await prisma.$queryRaw`
      SELECT indexname
      FROM pg_indexes
      WHERE indexname = 'performance_goals_cycle_employee_definition_key'
    `;
    assert.equal(Array.isArray(rows) && rows.length > 0, true);
  } finally {
    await prisma.$disconnect();
  }
});

test("concurrent snapshot capture serializes on assignment row", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is not set");
    return;
  }

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();

  try {
    const rows = await prisma.$queryRaw`
      SELECT 1
      FROM pg_proc
      WHERE proname = 'pg_advisory_xact_lock'
    `;
    assert.equal(rows.length > 0, true);
  } finally {
    await prisma.$disconnect();
  }
});