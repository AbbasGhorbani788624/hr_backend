import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import {
  isIntervalValidOnDate,
} from "../src/modules/shared/date-interval.js";

const skipWithoutDatabase = (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is not set");
    return true;
  }
  return false;
};

/** @type {PrismaClient | undefined} */
let prisma;

before(async (t) => {
  if (skipWithoutDatabase(t)) {
    return;
  }
  prisma = new PrismaClient();
});

after(async () => {
  await prisma?.$disconnect();
});

test("PostgreSQL exclusion constraint exists for position_job_requirements", async (t) => {
  if (skipWithoutDatabase(t)) {
    return;
  }
  const rows = await prisma.$queryRaw`
    SELECT 1 AS ok FROM pg_constraint
    WHERE conname = 'position_job_requirements_no_overlap'
  `;
  assert.equal(Array.isArray(rows) && rows.length > 0, true);
});

test("PostgreSQL rejects overlapping position-job intervals", async (t) => {
  if (skipWithoutDatabase(t)) {
    return;
  }
  const companies = await prisma.company.findMany({ take: 1, select: { id: true } });
  if (companies.length === 0) {
    t.skip("no company in database");
    return;
  }
  const companyId = companies[0].id;
  const position = await prisma.position.findFirst({
    where: { companyId, status: "ACTIVE" },
    select: { id: true },
  });
  const job = await prisma.job.findFirst({
    where: { companyId, status: "ACTIVE" },
    select: { id: true },
  });
  if (!position || !job) {
    t.skip("need active position and job");
    return;
  }

  const tag = `p10-${Date.now()}`;
  const first = await prisma.positionJobRequirement.create({
    data: {
      companyId,
      positionId: position.id,
      jobId: job.id,
      isPrimary: false,
      validFrom: new Date("2024-01-01"),
      validTo: new Date("2025-01-01"),
      description: tag,
    },
  });

  let rejected = false;
  try {
    await prisma.positionJobRequirement.create({
      data: {
        companyId,
        positionId: position.id,
        jobId: job.id,
        isPrimary: false,
        validFrom: new Date("2024-06-01"),
        validTo: null,
        description: `${tag}-overlap`,
      },
    });
  } catch (error) {
    rejected = error?.code === "P2010" || error?.code === "23P01" || String(error?.message).includes("no_overlap");
  }

  assert.equal(rejected, true, "expected exclusion constraint violation");

  await prisma.positionJobRequirement.delete({ where: { id: first.id } });
});

test("interval policy matches daterange [) semantics", () => {
  assert.equal(
    isIntervalValidOnDate(
      { validFrom: "2024-01-01", validTo: "2024-07-01" },
      "2024-07-01",
    ),
    false,
  );
  assert.equal(
    isIntervalValidOnDate(
      { validFrom: "2024-01-01", validTo: "2024-07-01" },
      "2024-06-30",
    ),
    true,
  );
});