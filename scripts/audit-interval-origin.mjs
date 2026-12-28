/**
 * Phase 3 — read-only: why structure intervals are missing (Ratoor / any company).
 * Requires: AUDIT_COMPANY_ID
 * Optional: AUDIT_OUTPUT (default: gozaresh-interval-origin.json)
 */
import "dotenv/config";
import { writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

const TEMPORAL_MIGRATION = "20261225120000_org_structure_temporal_intervals";

const prisma = new PrismaClient();

const companyId = process.env.AUDIT_COMPANY_ID?.trim();
if (!companyId) {
  console.error("AUDIT_COMPANY_ID is required");
  process.exit(1);
}

const outputPath =
  process.env.AUDIT_OUTPUT?.trim() || "gozaresh-interval-origin.json";

const iso = (d) => (d instanceof Date ? d.toISOString() : d);

const classifyRelativeToMigration = (entityCreatedAt, migration) => {
  if (!migration?.finished_at && !migration?.started_at) {
    return "MIGRATION_NOT_FOUND_OR_INCOMPLETE";
  }
  if (!entityCreatedAt) {
    return "UNKNOWN_ENTITY_TIME";
  }
  const created = new Date(entityCreatedAt);
  const finished = migration.finished_at ? new Date(migration.finished_at) : null;
  const started = migration.started_at ? new Date(migration.started_at) : null;

  if (finished && created > finished) {
    return "AFTER_MIGRATION_FINISHED";
  }
  if (started && created < started) {
    return "BEFORE_MIGRATION_STARTED";
  }
  if (finished && started && created >= started && created <= finished) {
    return "DURING_MIGRATION_WINDOW";
  }
  if (started && !finished && created >= started) {
    return "AFTER_MIGRATION_STARTED_NOT_FINISHED";
  }
  return "NOT_COMPARABLE";
};

try {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { id: true, name: true, createdAt: true },
  });
  if (!company) {
    console.error("Company not found");
    process.exit(1);
  }

  const [targetMigration, temporalMigrations, departments, positions, deptIntervalCount, posIntervalCount] =
    await Promise.all([
      prisma.$queryRaw`
        SELECT migration_name, started_at, finished_at, rolled_back_at, logs, applied_steps_count
        FROM _prisma_migrations
        WHERE migration_name = ${TEMPORAL_MIGRATION}
      `,
      prisma.$queryRaw`
        SELECT migration_name, started_at, finished_at, rolled_back_at
        FROM _prisma_migrations
        WHERE migration_name LIKE '%org_structure%' OR migration_name LIKE '%temporal%'
        ORDER BY started_at ASC NULLS LAST
      `,
      prisma.department.findMany({
        where: { companyId, status: "ACTIVE" },
        select: {
          id: true,
          name: true,
          companyId: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.position.findMany({
        where: { companyId, status: "ACTIVE" },
        select: {
          id: true,
          title: true,
          companyId: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.departmentStructureInterval.count({ where: { companyId } }),
      prisma.positionStructureInterval.count({ where: { companyId } }),
    ]);

  const migrationRow = targetMigration[0] ?? null;
  const migrationSuccess =
    migrationRow != null &&
    migrationRow.finished_at != null &&
    migrationRow.rolled_back_at == null;

  const deptRows = departments.map((d) => ({
    id: d.id,
    name: d.name,
    companyId: d.companyId,
    status: d.status,
    created_at: iso(d.createdAt),
    updated_at: iso(d.updatedAt),
    relativeToMigration: classifyRelativeToMigration(d.createdAt, migrationRow),
  }));

  const posRows = positions.map((p) => ({
    id: p.id,
    title: p.title,
    companyId: p.companyId,
    status: p.status,
    created_at: iso(p.createdAt),
    updated_at: iso(p.updatedAt),
    relativeToMigration: classifyRelativeToMigration(p.createdAt, migrationRow),
  }));

  const tally = (rows) =>
    rows.reduce((acc, r) => {
      acc[r.relativeToMigration] = (acc[r.relativeToMigration] ?? 0) + 1;
      return acc;
    }, {});

  const globalDeptIntervals = await prisma.departmentStructureInterval.count();
  const globalPosIntervals = await prisma.positionStructureInterval.count();

  const report = {
    meta: {
      generatedAt: new Date().toISOString(),
      companyId,
      companyName: company.name,
      temporalMigrationName: TEMPORAL_MIGRATION,
    },
    migration: {
      target: migrationRow
        ? {
            migration_name: migrationRow.migration_name,
            started_at: migrationRow.started_at
              ? iso(migrationRow.started_at)
              : null,
            finished_at: migrationRow.finished_at
              ? iso(migrationRow.finished_at)
              : null,
            rolled_back_at: migrationRow.rolled_back_at
              ? iso(migrationRow.rolled_back_at)
              : null,
            applied_steps_count: migrationRow.applied_steps_count ?? null,
            logs: migrationRow.logs ?? null,
            inferredStatus: migrationSuccess
              ? "SUCCESS"
              : migrationRow == null
                ? "NOT_RECORDED"
                : migrationRow.rolled_back_at
                  ? "ROLLED_BACK"
                  : migrationRow.finished_at == null
                    ? "INCOMPLETE_OR_FAILED"
                    : "UNKNOWN",
          }
        : null,
      relatedOrgStructureOrTemporal: temporalMigrations.map((m) => ({
        migration_name: m.migration_name,
        started_at: m.started_at ? iso(m.started_at) : null,
        finished_at: m.finished_at ? iso(m.finished_at) : null,
        rolled_back_at: m.rolled_back_at ? iso(m.rolled_back_at) : null,
      })),
    },
    intervalCounts: {
      companyDepartmentIntervals: deptIntervalCount,
      companyPositionIntervals: posIntervalCount,
      globalDepartmentIntervals: globalDeptIntervals,
      globalPositionIntervals: globalPosIntervals,
    },
    departmentCreationStats: {
      count: deptRows.length,
      minCreatedAt: deptRows[0]?.created_at ?? null,
      maxCreatedAt: deptRows[deptRows.length - 1]?.created_at ?? null,
      relativeToMigrationTally: tally(deptRows),
    },
    positionCreationStats: {
      count: posRows.length,
      minCreatedAt: posRows[0]?.created_at ?? null,
      maxCreatedAt: posRows[posRows.length - 1]?.created_at ?? null,
      relativeToMigrationTally: tally(posRows),
    },
    departments: deptRows,
    positions: posRows,
    companyCreatedAt: iso(company.createdAt),
  };

  writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  console.log("=== Phase 3: Interval origin audit ===");
  console.log(`Company: ${company.name}`);
  console.log(`Migration ${TEMPORAL_MIGRATION}:`, report.migration.target?.inferredStatus ?? "NOT_RECORDED");
  if (report.migration.target) {
    console.log("  started_at:", report.migration.target.started_at);
    console.log("  finished_at:", report.migration.target.finished_at);
    console.log("  rolled_back_at:", report.migration.target.rolled_back_at);
  }
  console.log("Dept intervals (company / global):", deptIntervalCount, "/", globalDeptIntervals);
  console.log("Pos intervals (company / global):", posIntervalCount, "/", globalPosIntervals);
  console.log("Dept relative tally:", report.departmentCreationStats.relativeToMigrationTally);
  console.log("Pos relative tally:", report.positionCreationStats.relativeToMigrationTally);
  console.log("JSON:", outputPath);
} finally {
  await prisma.$disconnect();
}