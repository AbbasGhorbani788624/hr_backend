CREATE TABLE "ai_studio_conversations" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "legacy_owner_id" UUID,
  "legacy_conversation_key" VARCHAR(128),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ai_studio_conversations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ai_studio_conversations_legacy_owner_id_key"
  ON "ai_studio_conversations"("legacy_owner_id");
CREATE UNIQUE INDEX "ai_studio_conversations_user_id_legacy_conversation_key_key"
  ON "ai_studio_conversations"("user_id", "legacy_conversation_key");
CREATE INDEX "ai_studio_conversations_user_id_created_at_idx"
  ON "ai_studio_conversations"("user_id", "created_at");

ALTER TABLE "ai_studio_conversations"
  ADD CONSTRAINT "ai_studio_conversations_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_studio_conversations"
  ADD CONSTRAINT "ai_studio_conversations_legacy_owner_id_fkey"
  FOREIGN KEY ("legacy_owner_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
