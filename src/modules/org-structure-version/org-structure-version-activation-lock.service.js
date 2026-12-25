import pg from "pg";

export const ORG_STRUCTURE_ACTIVATION_LOCK_NAMESPACE = 2_147_483_002;
export const ORG_STRUCTURE_ACTIVATION_LOCK_PREFIX = "org-struct-activate:";

const lockLabel = (companyId) =>
  `${ORG_STRUCTURE_ACTIVATION_LOCK_PREFIX}${companyId}`;

const logLock = (message, extra = {}) => {
  console.info(
    JSON.stringify({
      component: "org-structure-version-activation-lock",
      message,
      ...extra,
    }),
  );
};

const logLockError = (message, extra = {}) => {
  console.error(
    JSON.stringify({
      component: "org-structure-version-activation-lock",
      message,
      ...extra,
    }),
  );
};

export const withOrgStructureActivationLock = async (
  companyId,
  fn,
  { connectionString = process.env.DATABASE_URL } = {},
) => {
  if (!companyId) {
    const error = new Error("companyId is required for org structure activation lock");
    logLockError("lock_missing_company_id");
    return { status: "failed", error };
  }
  if (!connectionString) {
    const error = new Error("DATABASE_URL is not set");
    logLockError("lock_missing_database_url");
    return { status: "failed", error };
  }

  const client = new pg.Client({ connectionString });
  let connected = false;
  let locked = false;
  const key = lockLabel(companyId);

  try {
    await client.connect();
    connected = true;

    const lockResult = await client.query(
      `SELECT pg_try_advisory_lock($1::integer, hashtext($2::text)) AS acquired`,
      [ORG_STRUCTURE_ACTIVATION_LOCK_NAMESPACE, key],
    );
    locked = lockResult.rows[0]?.acquired === true;

    if (!locked) {
      logLock("lock_skipped", { companyId });
      return { status: "skipped", reason: "LOCK_HELD" };
    }

    const result = await fn();
    return { status: "completed", result };
  } catch (error) {
    logLockError("lock_or_callback_failed", {
      companyId,
      error: error instanceof Error ? error.message : String(error),
    });
    return { status: "failed", error };
  } finally {
    if (locked && connected) {
      try {
        await client.query(
          `SELECT pg_advisory_unlock($1::integer, hashtext($2::text))`,
          [ORG_STRUCTURE_ACTIVATION_LOCK_NAMESPACE, key],
        );
      } catch (unlockError) {
        logLockError("lock_unlock_failed", {
          companyId,
          error:
            unlockError instanceof Error
              ? unlockError.message
              : String(unlockError),
        });
      }
    }
    if (connected) {
      try {
        await client.end();
      } catch (endError) {
        logLockError("lock_client_end_failed", {
          companyId,
          error: endError instanceof Error ? endError.message : String(endError),
        });
      }
    }
  }
};