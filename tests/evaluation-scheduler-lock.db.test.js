import "dotenv/config";
import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import {
  EVALUATION_SCHEDULER_LOCK_NAMESPACE,
  EVALUATION_SCHEDULER_LOCK_PREFIX,
  withEvaluationSchedulerLock,
} from "../src/modules/evaluations/evaluation-scheduler-lock.service.js";
import { skipWithoutDatabase } from "./helpers/matrix-db-harness.js";

const companyA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const companyB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const lockKey = (companyId) =>
  `${EVALUATION_SCHEDULER_LOCK_PREFIX}${companyId}`;

test("two independent pg clients cannot hold the same company lock", async (t) => {
  if (skipWithoutDatabase(t)) {
    return;
  }

  const clientA = new pg.Client({ connectionString: process.env.DATABASE_URL });
  const clientB = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await clientA.connect();
  await clientB.connect();
  try {
    const first = await clientA.query(
      `SELECT pg_try_advisory_lock($1::integer, hashtext($2::text)) AS acquired`,
      [EVALUATION_SCHEDULER_LOCK_NAMESPACE, lockKey(companyA)],
    );
    assert.equal(first.rows[0].acquired, true);

    const second = await clientB.query(
      `SELECT pg_try_advisory_lock($1::integer, hashtext($2::text)) AS acquired`,
      [EVALUATION_SCHEDULER_LOCK_NAMESPACE, lockKey(companyA)],
    );
    assert.equal(second.rows[0].acquired, false);
  } finally {
    await clientA.query(
      `SELECT pg_advisory_unlock($1::integer, hashtext($2::text))`,
      [EVALUATION_SCHEDULER_LOCK_NAMESPACE, lockKey(companyA)],
    );
    await clientA.end();
    await clientB.end();
  }
});

test("two companies can hold independent scheduler locks", async (t) => {
  if (skipWithoutDatabase(t)) {
    return;
  }

  const clientA = new pg.Client({ connectionString: process.env.DATABASE_URL });
  const clientB = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await clientA.connect();
  await clientB.connect();
  try {
    const first = await clientA.query(
      `SELECT pg_try_advisory_lock($1::integer, hashtext($2::text)) AS acquired`,
      [EVALUATION_SCHEDULER_LOCK_NAMESPACE, lockKey(companyA)],
    );
    const second = await clientB.query(
      `SELECT pg_try_advisory_lock($1::integer, hashtext($2::text)) AS acquired`,
      [EVALUATION_SCHEDULER_LOCK_NAMESPACE, lockKey(companyB)],
    );
    assert.equal(first.rows[0].acquired, true);
    assert.equal(second.rows[0].acquired, true);
  } finally {
    await clientA.query(
      `SELECT pg_advisory_unlock($1::integer, hashtext($2::text))`,
      [EVALUATION_SCHEDULER_LOCK_NAMESPACE, lockKey(companyA)],
    );
    await clientB.query(
      `SELECT pg_advisory_unlock($1::integer, hashtext($2::text))`,
      [EVALUATION_SCHEDULER_LOCK_NAMESPACE, lockKey(companyB)],
    );
    await clientA.end();
    await clientB.end();
  }
});

test("withEvaluationSchedulerLock skips when another client holds the lock", async (t) => {
  if (skipWithoutDatabase(t)) {
    return;
  }

  const holder = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await holder.connect();
  try {
    await holder.query(
      `SELECT pg_try_advisory_lock($1::integer, hashtext($2::text)) AS acquired`,
      [EVALUATION_SCHEDULER_LOCK_NAMESPACE, lockKey(companyA)],
    );

    let ran = false;
    const skipped = await withEvaluationSchedulerLock(companyA, async () => {
      ran = true;
    });
    assert.equal(skipped.status, "skipped");
    assert.equal(ran, false);
  } finally {
    await holder.query(
      `SELECT pg_advisory_unlock($1::integer, hashtext($2::text))`,
      [EVALUATION_SCHEDULER_LOCK_NAMESPACE, lockKey(companyA)],
    );
    await holder.end();
  }
});

test("withEvaluationSchedulerLock releases lock after success", async (t) => {
  if (skipWithoutDatabase(t)) {
    return;
  }

  const first = await withEvaluationSchedulerLock(companyA, async () => "ok");
  assert.equal(first.status, "completed");
  assert.equal(first.result, "ok");

  const second = await withEvaluationSchedulerLock(companyA, async () => "again");
  assert.equal(second.status, "completed");
  assert.equal(second.result, "again");
});

test("withEvaluationSchedulerLock releases lock after callback error", async (t) => {
  if (skipWithoutDatabase(t)) {
    return;
  }

  const failed = await withEvaluationSchedulerLock(companyA, async () => {
    throw new Error("callback-failed");
  });
  assert.equal(failed.status, "failed");

  const after = await withEvaluationSchedulerLock(companyA, async () => "recovered");
  assert.equal(after.status, "completed");
  assert.equal(after.result, "recovered");
});
