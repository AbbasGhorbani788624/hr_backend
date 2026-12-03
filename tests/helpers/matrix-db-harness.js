import assert from "node:assert/strict";
import pg from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));

export const skipWithoutDatabase = (t, extraMessage = "") => {
  if (!process.env.DATABASE_URL) {
    t.skip(`DATABASE_URL is not set${extraMessage ? `: ${extraMessage}` : ""}`);
    return true;
  }
  return false;
};

export const ensureJwtSecrets = () => {
  if (
    !process.env.ACCESS_TOKEN_SECRET_KEY ||
    process.env.ACCESS_TOKEN_SECRET_KEY.length < 32
  ) {
    process.env.ACCESS_TOKEN_SECRET_KEY =
      "ci-test-access-token-secret-key-32ch";
  }
};

export const ensureSuperAdminSeedVars = (t) => {
  const required = [
    "SUPER_ADMIN_FIRST_NAME",
    "SUPER_ADMIN_LAST_NAME",
    "SUPER_ADMIN_USERNAME",
    "SUPER_ADMIN_EMAIL",
    "SUPER_ADMIN_PASSWORD",
  ];
  const missing = required.filter((key) => !process.env[key]?.trim());
  if (missing.length > 0) {
    t.skip(
      `Seed env missing (${missing.join(", ")}). Run node seed.js after migrate.`,
    );
    return false;
  }
  return true;
};

/** @returns {Promise<pg.Client>} */
export const connectPg = async () => {
  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL,
  });
  await client.connect();
  return client;
};

/** @type {Promise<void> | null} */
let goalAlignmentConstraintsPromise = null;

export const applyGoalAlignmentConstraints = async () => {
  if (goalAlignmentConstraintsPromise) {
    return goalAlignmentConstraintsPromise;
  }

  goalAlignmentConstraintsPromise = (async () => {
    const scriptPath = join(
      __dirname,
      "..",
      "..",
      "scripts",
      "apply-goal-alignment-db-constraints.js",
    );
    const source = readFileSync(scriptPath, "utf8");
    const match = source.match(/const GOAL_ALIGNMENT_SQL = `([\s\S]*?)`;/);
    if (!match) {
      throw new Error("Could not parse GOAL_ALIGNMENT_SQL from apply script");
    }
    const client = await connectPg();
    const lockKey = 83_131;
    try {
      await client.query("SELECT pg_advisory_lock($1)", [lockKey]);
      const { rows } = await client.query(
        `SELECT 1 FROM pg_trigger WHERE tgname = 'goal_alignments_prevent_cycle'`,
      );
      if (rows.length === 0) {
        await client.query(match[1]);
      }
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [lockKey]);
      await client.end();
    }
  })();

  try {
    await goalAlignmentConstraintsPromise;
  } catch (error) {
    goalAlignmentConstraintsPromise = null;
    throw error;
  }
};

export const buildCookieHeader = (injectResponse) => {
  const cookies = injectResponse.cookies ?? [];
  return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
};

export const injectWithCookies = (app, cookies, options) =>
  app.inject({
    ...options,
    headers: {
      ...(options.headers ?? {}),
      cookie: cookies,
    },
  });

export const parseData = (response) => {
  const body = response.json();
  assert.equal(body.success, true, response.payload);
  return body.data;
};

/**
 * @param {import('fastify').FastifyInstance} app
 */
export const login = async (app, identifier, password) => {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { identifier, password },
  });
  assert.equal(
    response.statusCode,
    200,
    `login failed for ${identifier}: ${response.payload}`,
  );
  return {
    cookies: buildCookieHeader(response),
    data: parseData(response),
  };
};

export const uniqueRunTag = () =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;