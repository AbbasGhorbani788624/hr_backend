import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const prisma = new PrismaClient();
const MARKER = "DEMO_SEED_V1";

async function counts(companyId) {
  return {
    employees: await prisma.employee.count({ where: { companyId } }),
    positionAssignments: await prisma.employeePositionAssignment.count({
      where: { companyId, deletedAt: null },
    }),
    jobAssignments: await prisma.employeeJobAssignment.count({ where: { companyId } }),
    profilePerformance: await prisma.profilePerformanceEntry.count({ where: { companyId } }),
    profileCompetency: await prisma.profileCompetencyEntry.count({ where: { companyId } }),
  };
}

function runSeed() {
  const out = execSync("npm run seed:demo", {
    cwd: root,
    encoding: "utf8",
    env: process.env,
  });
  const match = out.match(/\{[\s\S]*"assignmentSeedKeys"[\s\S]*\}\s*$/);
  return match ? JSON.parse(match[0]) : null;
}

async function main() {
  const company = await prisma.company.findFirst({
    where: { description: { contains: MARKER } },
  });
  if (!company) {
    console.log(JSON.stringify({ ok: false, error: "no demo company" }));
    process.exitCode = 1;
    return;
  }

  const before = await counts(company.id);
  const runs = [];
  for (let i = 0; i < 3; i += 1) {
  runs.push(runSeed());
  }
  const after = await counts(company.id);

  const keysStable =
    runs.length === 3 &&
    JSON.stringify(runs[0]?.assignmentSeedKeys) === JSON.stringify(runs[1]?.assignmentSeedKeys) &&
    JSON.stringify(runs[1]?.assignmentSeedKeys) === JSON.stringify(runs[2]?.assignmentSeedKeys);

  const countsStable = JSON.stringify(before) === JSON.stringify(after);

  console.log(
    JSON.stringify(
      {
        ok: keysStable && countsStable,
        companyId: company.id,
        countsBefore: before,
        countsAfter: after,
        keysStable,
        countsStable,
        assignmentSeedKeys: runs[2]?.assignmentSeedKeys,
      },
      null,
      2,
    ),
  );
  if (!keysStable || !countsStable) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());