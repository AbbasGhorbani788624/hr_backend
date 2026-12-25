ALTER TABLE "org_structure_versions" ADD COLUMN "approval_note" TEXT;

CREATE TABLE "org_structure_version_status_history" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "from_status" "OrgStructureVersionStatus",
    "to_status" "OrgStructureVersionStatus" NOT NULL,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "metadata" JSONB,

    CONSTRAINT "org_structure_version_status_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "org_structure_version_status_history_version_id_changed_at_idx" ON "org_structure_version_status_history"("version_id", "changed_at");
CREATE INDEX "org_structure_version_status_history_company_id_version_id_idx" ON "org_structure_version_status_history"("company_id", "version_id");

ALTER TABLE "org_structure_version_status_history" ADD CONSTRAINT "org_structure_version_status_history_version_id_company_id_fkey" FOREIGN KEY ("version_id", "company_id") REFERENCES "org_structure_versions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE "org_structure_version_status_history" ADD CONSTRAINT "org_structure_version_status_history_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;