import assert from "node:assert/strict";
import { test } from "node:test";
import { connectPg, skipWithoutDatabase } from "./helpers/matrix-db-harness.js";

test("PostgreSQL blocks direct removal of the last active Super Admin", async (t) => {
  if (skipWithoutDatabase(t)) return;

  const client = await connectPg();
  try {
    const activeAdmins = await client.query(`
      SELECT u.id
      FROM users u
      WHERE u.is_active = TRUE
        AND EXISTS (
          SELECT 1
          FROM user_company_roles ucr
          JOIN roles r ON r.id = ucr.role_id
          WHERE ucr.user_id = u.id
            AND ucr.company_id IS NULL
            AND r.company_id IS NULL
            AND r.code = 'SUPER_ADMIN'
        )
    `);
    if (activeAdmins.rowCount !== 1) {
      t.skip("Requires an isolated database with exactly one active Super Admin");
      return;
    }

    const userId = activeAdmins.rows[0].id;
    await client.query("BEGIN");
    try {
      await client.query("SAVEPOINT deactivate_last_admin");
      await assert.rejects(
        client.query("UPDATE users SET is_active = FALSE WHERE id = $1", [
          userId,
        ]),
        (error) => {
          assert.equal(error.code, "23514");
          assert.match(error.message, /LAST_SUPER_ADMIN/);
          return true;
        },
      );
      await client.query("ROLLBACK TO SAVEPOINT deactivate_last_admin");

      const assignment = await client.query(
        `
          SELECT ucr.id
          FROM user_company_roles ucr
          JOIN roles r ON r.id = ucr.role_id
          WHERE ucr.user_id = $1
            AND ucr.company_id IS NULL
            AND r.company_id IS NULL
            AND r.code = 'SUPER_ADMIN'
          LIMIT 1
        `,
        [userId],
      );
      await client.query("SAVEPOINT remove_last_admin_role");
      await assert.rejects(
        client.query("DELETE FROM user_company_roles WHERE id = $1", [
          assignment.rows[0].id,
        ]),
        (error) => {
          assert.equal(error.code, "23514");
          assert.match(error.message, /LAST_SUPER_ADMIN/);
          return true;
        },
      );
      await client.query("ROLLBACK TO SAVEPOINT remove_last_admin_role");

      await client.query("SAVEPOINT delete_last_admin");
      await assert.rejects(
        client.query("DELETE FROM users WHERE id = $1", [userId]),
        (error) => {
          assert.equal(error.code, "23514");
          assert.match(error.message, /LAST_SUPER_ADMIN/);
          return true;
        },
      );
      await client.query("ROLLBACK TO SAVEPOINT delete_last_admin");
    } finally {
      await client.query("ROLLBACK");
    }
  } finally {
    await client.end();
  }
});
