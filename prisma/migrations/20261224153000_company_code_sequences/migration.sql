-- CreateTable
CREATE TABLE "company_code_sequences" (
    "company_id" UUID NOT NULL,
    "sequence_key" VARCHAR(16) NOT NULL,
    "last_number" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_code_sequences_pkey" PRIMARY KEY ("company_id","sequence_key")
);

-- AddForeignKey
ALTER TABLE "company_code_sequences" ADD CONSTRAINT "company_code_sequences_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;