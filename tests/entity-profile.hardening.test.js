import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import {
  assertAiRunEntityProfileLink,
  assertAiRunIdempotentPayload,
} from "../src/modules/entity-profile/entity-profile.validation.js";
import { createAiRun } from "../src/modules/entity-profile/entity-profile.service.js";

const baseAiRunInput = {
  companyId: "11111111-1111-4111-8111-111111111111",
  scope: "JOB",
  owner: { jobId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
  targetSection: "COMPETENCY",
  inputSnapshot: { a: 1 },
  inputHash: "hash-v1",
  requestedById: "22222222-2222-4222-8222-222222222222",
};

test("assertAiRunIdempotentPayload rejects different inputHash", () => {
  assert.throws(
    () =>
      assertAiRunIdempotentPayload(
        { inputHash: "old" },
        "new",
      ),
    (error) => error.code === "AI_RUN_IDEMPOTENCY_CONFLICT",
  );
});

test("assertAiRunEntityProfileLink rejects scope mismatch", () => {
  assert.throws(
    () =>
      assertAiRunEntityProfileLink(
        "company-1",
        "JOB",
        { jobId: "job-1" },
        {
          companyId: "company-1",
          scope: "POSITION",
          jobId: "job-1",
        },
      ),
    (error) => error.code === "ENTITY_PROFILE_SCOPE_MISMATCH",
  );
});

test("assertAiRunEntityProfileLink rejects owner id mismatch", () => {
  assert.throws(
    () =>
      assertAiRunEntityProfileLink(
        "company-1",
        "JOB",
        { jobId: "job-1" },
        {
          companyId: "company-1",
          scope: "JOB",
          contentSource: "AI",
          jobId: "job-2",
        },
      ),
    (error) => error.code === "ENTITY_PROFILE_OWNER_MISMATCH",
  );
});

test("assertAiRunEntityProfileLink rejects a manager-owned profile", () => {
  assert.throws(
    () =>
      assertAiRunEntityProfileLink(
        "company-1",
        "JOB",
        { jobId: "job-1" },
        {
          companyId: "company-1",
          scope: "JOB",
          contentSource: "MANAGER",
          jobId: "job-1",
        },
      ),
    (error) => error.code === "AI_RUN_PROFILE_SOURCE_MISMATCH",
  );
});

test("createAiRun returns existing run when idempotency key and hash match", async () => {
  const existing = {
    id: "run-1",
    inputHash: "hash-v1",
    status: "PENDING",
  };
  const prisma = {
    $transaction: async (fn) =>
      fn({
        entityProfile: { findFirst: async () => null },
        aiRun: {
          findFirst: async () => existing,
          create: async () => {
            throw new Error("should not create");
          },
        },
      }),
  };

  const result = await createAiRun(prisma, {
    ...baseAiRunInput,
    idempotencyKey: "idem-1",
  });

  assert.equal(result.id, "run-1");
});

test("createAiRun rejects duplicate idempotency key with different hash", async () => {
  const prisma = {
    $transaction: async (fn) =>
      fn({
        entityProfile: { findFirst: async () => null },
        aiRun: {
          findFirst: async () => ({
            id: "run-1",
            inputHash: "other-hash",
          }),
          create: async () => {
            throw new Error("should not create");
          },
        },
      }),
  };

  await assert.rejects(
    () =>
      createAiRun(prisma, {
        ...baseAiRunInput,
        idempotencyKey: "idem-1",
      }),
    (error) => error.code === "AI_RUN_IDEMPOTENCY_CONFLICT",
  );
});

test("createAiRun recovers after concurrent unique violation", async () => {
  const existing = {
    id: "run-winner",
    inputHash: "hash-v1",
    status: "PENDING",
  };
  let findCount = 0;

  const prisma = {
    $transaction: async (fn) =>
      fn({
        entityProfile: { findFirst: async () => null },
        aiRun: {
          findFirst: async () => {
            findCount += 1;
            return findCount > 1 ? existing : null;
          },
          create: async () => {
            const error = new Error("Unique");
            error.code = "P2002";
            throw error;
          },
        },
      }),
  };

  const result = await createAiRun(prisma, {
    ...baseAiRunInput,
    idempotencyKey: "idem-race",
  });

  assert.equal(result.id, "run-winner");
  assert.equal(findCount, 2);
});

test("createAiRun validates entityProfileId link before insert", async () => {
  const prisma = {
    $transaction: async (fn) =>
      fn({
        entityProfile: {
          findFirst: async () => ({
            companyId: baseAiRunInput.companyId,
            scope: "JOB",
            contentSource: "AI",
            jobId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          }),
        },
        aiRun: {
          findFirst: async () => null,
          create: async () => {
            throw new Error("should not create");
          },
        },
      }),
  };

  await assert.rejects(
    () =>
      createAiRun(prisma, {
        ...baseAiRunInput,
        entityProfileId: "profile-1",
      }),
    (error) => error.code === "ENTITY_PROFILE_OWNER_MISMATCH",
  );
});

const requiredPhase2Indexes = [
  "entity_profiles_owner_source_version_key",
  "ai_runs_idempotency_key",
  "entity_profiles_active_company_source_key",
  "entity_profiles_active_department_source_key",
  "entity_profiles_active_position_source_key",
  "entity_profiles_active_job_source_key",
  "entity_profiles_active_employee_source_key",
  "company_competencies_active_per_owner_source_key",
  "department_competencies_active_per_owner_source_key",
  "position_competencies_active_per_owner_source_key",
  "job_competencies_active_per_owner_source_key",
  "person_competencies_active_per_owner_source_key",
];

test("PostgreSQL has Phase 2 entity profile indexes", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is not set");
    return;
  }

  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL,
  });
  await client.connect();

  try {
    const { rows } = await client.query(
      `SELECT indexname
       FROM pg_indexes
       WHERE schemaname = 'public'
         AND indexname = ANY($1::text[])`,
      [requiredPhase2Indexes],
    );

    const found = new Set(rows.map((row) => row.indexname));
    for (const name of requiredPhase2Indexes) {
      assert.equal(
        found.has(name),
        true,
        `missing index ${name}`,
      );
    }
  } finally {
    await client.end();
  }
});

test("company competency ownership trigger accepts a manager profile line", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is not set");
    return;
  }

  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL,
  });
  await client.connect();

  try {
    await client.query("BEGIN");
    const seed = await client.query(
      `SELECT c.company_id, c.id AS competency_id, l.id AS level_id,
              (SELECT id FROM users LIMIT 1) AS user_id,
              COALESCE((
                SELECT MAX(p.version) + 1
                FROM entity_profiles p
                WHERE p.company_id = c.company_id
                  AND p.scope = 'COMPANY'
                  AND p.content_source = 'MANAGER'
              ), 1) AS version
       FROM competencies c
       JOIN competency_levels l ON l.competency_id = c.id
       WHERE c.status = 'ACTIVE'
         AND EXISTS (SELECT 1 FROM users)
       LIMIT 1`,
    );

    if (seed.rowCount === 0) {
      t.skip("seed data missing an active company competency and level");
      return;
    }

    const row = seed.rows[0];
    const profileId = randomUUID();
    await client.query(
      `INSERT INTO entity_profiles
         (id, company_id, scope, content_source, version, status, created_by,
          created_at, updated_at)
       VALUES ($1, $2, 'COMPANY', 'MANAGER', $3, 'DRAFT', $4, now(), now())`,
      [profileId, row.company_id, row.version, row.user_id],
    );
    await client.query(
      `INSERT INTO company_competencies
         (id, company_id, competency_id, expected_level_id, profile_id,
          source, status, importance)
       VALUES ($1, $2, $3, $4, $5, 'MANAGER', 'DRAFT', 'IMPORTANT')`,
      [
        randomUUID(),
        row.company_id,
        row.competency_id,
        row.level_id,
        profileId,
      ],
    );
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});

test("entity_profile_sections rejects company_id mismatch with profile", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is not set");
    return;
  }

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();

  try {
    const company = await prisma.company.findFirst({
      select: { id: true },
    });
    const user = await prisma.user.findFirst({ select: { id: true } });

    if (!company || !user) {
      t.skip("seed data missing company or user");
      return;
    }

    const profile = await prisma.entityProfile.create({
      data: {
        companyId: company.id,
        scope: "COMPANY",
        version: 999_001,
        status: "DRAFT",
        createdById: user.id,
      },
    });

    const otherCompany = await prisma.company.findFirst({
      where: { id: { not: company.id } },
      select: { id: true },
    });

    if (!otherCompany) {
      t.skip("need second company for mismatch test");
      await prisma.entityProfile.delete({ where: { id: profile.id } });
      return;
    }

    await assert.rejects(
      () =>
        prisma.entityProfileSection.create({
          data: {
            companyId: otherCompany.id,
            profileId: profile.id,
            sectionType: "PERFORMANCE",
            source: "MANAGER",
            status: "DRAFT",
          },
        }),
      (error) => error?.code === "P2003",
    );

    await prisma.entityProfile.delete({ where: { id: profile.id } });
  } finally {
    await prisma.$disconnect();
  }
});