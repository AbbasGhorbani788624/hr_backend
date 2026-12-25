-- CreateEnum
CREATE TYPE "DepartmentUnitRole" AS ENUM ('OPERATIONAL', 'SUPPORT', 'REVENUE_CENTER');

-- AlterTable
ALTER TABLE "departments" ADD COLUMN "unit_role" "DepartmentUnitRole";