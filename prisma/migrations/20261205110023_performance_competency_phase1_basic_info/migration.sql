-- AlterTable
ALTER TABLE "company_competencies" ADD COLUMN     "assessment_method" "CompetencyMeasurementMethod";

-- AlterTable
ALTER TABLE "department_competencies" ADD COLUMN     "assessment_method" "CompetencyMeasurementMethod";

-- AlterTable
ALTER TABLE "departments" ADD COLUMN     "mission" TEXT,
ADD COLUMN     "process" TEXT,
ADD COLUMN     "supplementary_description" TEXT;

-- AlterTable
ALTER TABLE "job_competencies" ADD COLUMN     "assessment_method" "CompetencyMeasurementMethod";

-- AlterTable
ALTER TABLE "jobs" ADD COLUMN     "supplementary_description" TEXT;

-- AlterTable
ALTER TABLE "person_competencies" ADD COLUMN     "assessment_method" "CompetencyMeasurementMethod",
ADD COLUMN     "description" TEXT,
ADD COLUMN     "importance" "RequirementImportance" NOT NULL DEFAULT 'IMPORTANT',
ADD COLUMN     "weight" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "position_competencies" ADD COLUMN     "assessment_method" "CompetencyMeasurementMethod";

-- AlterTable
ALTER TABLE "positions" ADD COLUMN     "supplementary_description" TEXT;
