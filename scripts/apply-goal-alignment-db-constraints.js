/**
 * Applies goal-alignment PostgreSQL objects from database_constraints.sql
 * (not covered by Prisma migrations). Safe to run repeatedly.
 *
 * Usage: DATABASE_URL=... node scripts/apply-goal-alignment-db-constraints.js
 */
import pg from "pg";

const GOAL_ALIGNMENT_SQL = `
CREATE OR REPLACE FUNCTION hr_lock_company(p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_company_id IS NULL THEN
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_company_id::text, 0));
END;
$$;

CREATE OR REPLACE FUNCTION prevent_goal_alignment_cycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  cycle_found boolean;
BEGIN
  IF NEW.from_definition_id = NEW.to_definition_id THEN
    RAISE EXCEPTION 'goal alignment cannot reference itself'
      USING ERRCODE = '23514';
  END IF;

  PERFORM hr_lock_company(NEW.company_id);

  WITH RECURSIVE walk AS (
    SELECT NEW.to_definition_id AS current_id
    UNION ALL
    SELECT g.to_definition_id
    FROM goal_alignments g
    INNER JOIN walk w ON g.from_definition_id = w.current_id
    WHERE g.company_id = NEW.company_id
      AND (TG_OP = 'INSERT' OR g.id IS DISTINCT FROM NEW.id)
  )
  SELECT EXISTS (
    SELECT 1 FROM walk WHERE current_id = NEW.from_definition_id
  )
  INTO cycle_found;

  IF cycle_found THEN
    RAISE EXCEPTION 'goal alignment cycle detected in goal_alignments'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.goal_alignments') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_trigger WHERE tgname = 'goal_alignments_prevent_cycle'
     ) THEN
    CREATE TRIGGER goal_alignments_prevent_cycle
      BEFORE INSERT OR UPDATE OF from_definition_id, to_definition_id, company_id
      ON goal_alignments
      FOR EACH ROW
      EXECUTE FUNCTION prevent_goal_alignment_cycle();
  END IF;

  IF to_regclass('public.goal_alignments') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint WHERE conname = 'goal_alignments_distinct_ends_check'
     ) THEN
    ALTER TABLE goal_alignments
      ADD CONSTRAINT goal_alignments_distinct_ends_check
      CHECK (from_definition_id <> to_definition_id);
  END IF;
END $$;
`;

const main = async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("DATABASE_URL is not set");
    process.exitCode = 1;
    return;
  }

  const client = new pg.Client({ connectionString });
  const lockKey = 83_131;
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [lockKey]);
    const { rows } = await client.query(
      `SELECT 1 FROM pg_trigger WHERE tgname = 'goal_alignments_prevent_cycle'`,
    );
    if (rows.length === 0) {
      await client.query(GOAL_ALIGNMENT_SQL);
      console.log("Goal alignment constraints applied (idempotent).");
    } else {
      console.log("Goal alignment constraints already present; skipped.");
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [lockKey]);
    await client.end();
  }
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});