DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "ai_runs"
    WHERE "idempotency_key" IS NOT NULL
    GROUP BY "company_id", "idempotency_key"
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'duplicate AI run idempotency keys require manual resolution';
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS "ai_runs_idempotency_key"
ON "ai_runs" ("company_id", "idempotency_key")
WHERE "idempotency_key" IS NOT NULL;
