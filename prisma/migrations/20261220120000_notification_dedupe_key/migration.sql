ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "dedupe_key" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "notifications_company_user_dedupe_key"
  ON "notifications" ("company_id", "user_id", "dedupe_key")
  WHERE "dedupe_key" IS NOT NULL;