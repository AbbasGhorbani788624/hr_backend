-- Evaluation 360 phase 7: external evaluator secure access grants

CREATE TABLE "evaluation_external_access_grants" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "assignment_id" UUID NOT NULL,
  "external_contact_id" UUID NOT NULL,
  "token_hash" VARCHAR(128) NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "revoked_at" TIMESTAMP(3),
  "last_access_at" TIMESTAMP(3),
  "created_by" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "evaluation_external_access_grants_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "evaluation_external_access_grants_id_company_id_key"
  ON "evaluation_external_access_grants"("id", "company_id");

CREATE UNIQUE INDEX "evaluation_external_access_grants_token_hash_key"
  ON "evaluation_external_access_grants"("token_hash");

CREATE INDEX "evaluation_external_access_grants_company_assignment_idx"
  ON "evaluation_external_access_grants"("company_id", "assignment_id");

ALTER TABLE "evaluation_external_access_grants"
  ADD CONSTRAINT "evaluation_external_access_grants_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_external_access_grants"
  ADD CONSTRAINT "evaluation_external_access_grants_assignment_id_company_id_fkey"
  FOREIGN KEY ("assignment_id", "company_id")
  REFERENCES "evaluation_assignments"("id", "company_id")
  ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE "evaluation_external_access_grants"
  ADD CONSTRAINT "evaluation_external_access_grants_external_contact_id_company_id_fkey"
  FOREIGN KEY ("external_contact_id", "company_id")
  REFERENCES "evaluation_external_contacts"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "evaluation_external_access_grants"
  ADD CONSTRAINT "evaluation_external_access_grants_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluation_form_responses"
  ADD CONSTRAINT "evaluation_form_responses_external_submitter_fkey"
  FOREIGN KEY ("submitted_by_external_contact_id", "company_id")
  REFERENCES "evaluation_external_contacts"("id", "company_id")
  ON DELETE RESTRICT ON UPDATE RESTRICT;