-- CreateEnum
CREATE TYPE "CompanyRegion" AS ENUM ('IRAN', 'INTERNATIONAL');

-- CreateEnum
CREATE TYPE "ActiveStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "JobProficiencyLevel" AS ENUM ('BEGINNER', 'BASIC', 'INTERMEDIATE', 'ADVANCED', 'EXPERT');

-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('PERMANENT', 'CONTRACT', 'PART_TIME', 'INTERN', 'OTHER');

-- CreateEnum
CREATE TYPE "EmploymentStatus" AS ENUM ('ACTIVE', 'ON_LEAVE', 'TERMINATED');

-- CreateEnum
CREATE TYPE "EducationDegree" AS ENUM ('BELOW_DIPLOMA', 'DIPLOMA', 'ASSOCIATE', 'BACHELOR', 'MASTER', 'PROFESSIONAL_DOCTORATE', 'DOCTORATE', 'POST_DOCTORATE');

-- CreateEnum
CREATE TYPE "ExperienceType" AS ENUM ('EMPLOYMENT', 'FREELANCE');

-- CreateEnum
CREATE TYPE "CertificateType" AS ENUM ('NONE', 'INTERNAL', 'INTERNATIONAL');

-- CreateEnum
CREATE TYPE "PositionType" AS ENUM ('MANAGERIAL', 'SUPERVISORY', 'EXPERT', 'OPERATIONAL', 'ADMINISTRATIVE', 'SUPPORT', 'TRAINEE');

-- CreateEnum
CREATE TYPE "ManagementLevel" AS ENUM ('TOP', 'MIDDLE', 'FIRST_LINE');

-- CreateEnum
CREATE TYPE "AssignmentType" AS ENUM ('PRIMARY', 'TEMPORARY', 'PROJECT');

-- CreateEnum
CREATE TYPE "AssignmentStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'ENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PositionRelationType" AS ENUM ('MANAGERIAL', 'REPORTING', 'SUPERVISORY');

-- CreateEnum
CREATE TYPE "ImportanceLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AuthorityType" AS ENUM ('FINANCIAL', 'MANAGERIAL', 'TECHNICAL', 'ADMINISTRATIVE');

-- CreateEnum
CREATE TYPE "PositionConditionType" AS ENUM ('EDUCATION', 'EXPERIENCE', 'SKILL', 'CERTIFICATE');

-- CreateEnum
CREATE TYPE "CompetencyType" AS ENUM ('GENERAL', 'SPECIALIZED', 'MANAGERIAL', 'BEHAVIORAL');

-- CreateEnum
CREATE TYPE "CompetencyMeasurementMethod" AS ENUM ('EXAM', 'OBSERVATION', 'INTERVIEW', 'ASSESSMENT');

-- CreateEnum
CREATE TYPE "RequirementImportance" AS ENUM ('ESSENTIAL', 'IMPORTANT', 'PREFERRED');

-- CreateEnum
CREATE TYPE "CompetencySource" AS ENUM ('SELF_DECLARED', 'ASSESSMENT', 'EXAM', 'AI');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('APPROVED', 'PENDING');

-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "JobAnalysisMethod" AS ENUM ('INTERVIEW', 'QUESTIONNAIRE', 'OBSERVATION', 'AI');

-- CreateEnum
CREATE TYPE "JobAnalysisStatus" AS ENUM ('DRAFT', 'UNDER_REVIEW', 'APPROVED');

-- CreateEnum
CREATE TYPE "TaskFrequency" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY', 'OCCASIONAL');

-- CreateEnum
CREATE TYPE "KnowledgeSkillCategory" AS ENUM ('KNOWLEDGE', 'SKILL', 'ABILITY');

-- CreateEnum
CREATE TYPE "WorkConditionType" AS ENUM ('ENVIRONMENT', 'PHYSICAL', 'PSYCHOLOGICAL', 'TIME');

-- CreateEnum
CREATE TYPE "InteractionType" AS ENUM ('INTERNAL', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "PermissionScope" AS ENUM ('GLOBAL', 'COMPANY', 'DEPARTMENT', 'OWN', 'ASSIGNED');

-- CreateEnum
CREATE TYPE "PositionScopeType" AS ENUM ('OWN_POSITION', 'SUBORDINATES', 'DEPARTMENT');

-- CreateEnum
CREATE TYPE "WorkflowModule" AS ENUM ('PERFORMANCE', 'COMPETENCY', 'JOB_ANALYSIS');

-- CreateEnum
CREATE TYPE "WorkflowActorType" AS ENUM ('EMPLOYEE', 'MANAGER', 'HR', 'APPROVER');

-- CreateEnum
CREATE TYPE "WorkflowInstanceStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "WorkflowTaskType" AS ENUM ('SELF_EVALUATION', 'REVIEW', 'APPROVAL');

-- CreateEnum
CREATE TYPE "WorkflowTaskStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ProfileAiStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ProfileSubject" AS ENUM ('PERSON', 'JOB', 'POSITION');

-- CreateEnum
CREATE TYPE "ProfileSectionKind" AS ENUM ('PERFORMANCE', 'COMPETENCY');

-- CreateEnum
CREATE TYPE "EntityProfileScope" AS ENUM ('COMPANY', 'DEPARTMENT', 'POSITION', 'JOB', 'EMPLOYEE');

-- CreateEnum
CREATE TYPE "EntityProfileStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'SUPERSEDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DepartmentCompetencyPropagationScopeMode" AS ENUM ('DIRECT_POSITIONS', 'SUBTREE_POSITIONS', 'SELECTED_POSITIONS');

-- CreateEnum
CREATE TYPE "DepartmentCompetencyPropagationStatus" AS ENUM ('ACTIVE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EntityProfileSectionType" AS ENUM ('PERFORMANCE', 'COMPETENCY');

-- CreateEnum
CREATE TYPE "EntityProfileSectionStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "EntityProfileContentSource" AS ENUM ('ADMIN', 'AI', 'EMPLOYEE_INPUT', 'MANAGER');

-- CreateEnum
CREATE TYPE "AiRunTargetSection" AS ENUM ('PERFORMANCE', 'COMPETENCY');

-- CreateEnum
CREATE TYPE "AiRunStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'APPLIED');

-- CreateEnum
CREATE TYPE "PerformanceGoalDefinitionStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'SUPERSEDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "GoalMeasurementMethodType" AS ENUM ('NUMERIC', 'PERCENTAGE', 'SCORE', 'QUALITATIVE');

-- CreateEnum
CREATE TYPE "GoalMeasurementDirection" AS ENUM ('INCREASE', 'DECREASE', 'MAINTAIN');

-- CreateEnum
CREATE TYPE "GoalDataSourceType" AS ENUM ('INTERNAL', 'MANAGEMENT', 'SURVEY', 'MANUAL', 'OTHER');

-- CreateEnum
CREATE TYPE "GoalDefinitionMeasurementFrequency" AS ENUM ('MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'END_OF_PERIOD');

-- CreateEnum
CREATE TYPE "GoalQualitativeAchievementLevel" AS ENUM ('NOT_ACHIEVED', 'PARTIALLY_ACHIEVED', 'ACHIEVED', 'EXCEEDED');

-- CreateEnum
CREATE TYPE "GoalAlignmentType" AS ENUM ('VERTICAL', 'HORIZONTAL');

-- CreateEnum
CREATE TYPE "JobCareerPathType" AS ENUM ('VERTICAL', 'HORIZONTAL', 'TRANSITION');

-- CreateEnum
CREATE TYPE "CompetencyLineStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "EvaluationCycleStatus" AS ENUM ('DRAFT', 'ACTIVE', 'COMPLETED');

-- CreateEnum
CREATE TYPE "EvaluationAssignmentStatus" AS ENUM ('PENDING', 'ACTIVE', 'CLOSED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EvaluationPhaseKind" AS ENUM ('INITIAL', 'DURING', 'FINAL');

-- CreateEnum
CREATE TYPE "EvaluationPhaseStatus" AS ENUM ('UPCOMING', 'OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "EvaluationRelationship" AS ENUM ('TOP_DOWN', 'BOTTOM_UP', 'PEER', 'INTERNAL_CUSTOMER', 'EXTERNAL_CUSTOMER');

-- CreateEnum
CREATE TYPE "EvaluationCloseReason" AS ENUM ('INITIAL_GOAL_AGREEMENT_EXPIRED', 'PHASE_TASKS_INCOMPLETE', 'ADMIN_CANCELLED', 'OTHER');

-- CreateEnum
CREATE TYPE "EvaluationFormTemplateStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "EvaluationFormQuestionType" AS ENUM ('TEXT', 'SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'YES_NO', 'RATING_SCALE');

-- CreateEnum
CREATE TYPE "EvaluationFormSnapshotKind" AS ENUM ('FINAL_EVALUATION', 'SELF_ASSESSMENT');

-- CreateEnum
CREATE TYPE "EvaluationFormSource" AS ENUM ('ADMIN_DEFINED', 'AI_GENERATED');

-- CreateEnum
CREATE TYPE "EvaluationGoalStatus" AS ENUM ('DRAFT', 'PENDING_AGREEMENT', 'LOCKED');

-- CreateEnum
CREATE TYPE "EvaluationGoalRevisionSource" AS ENUM ('AI_SUGGESTION', 'EVALUATOR_EDIT');

-- CreateEnum
CREATE TYPE "EvaluationAiRunKind" AS ENUM ('GOAL_SUGGESTION', 'SELF_ASSESSMENT_FORM', 'SELF_ASSESSMENT_ANALYSIS', 'TEXT_FORMALIZATION', 'FINAL_FORM_GENERATION', 'FAIRNESS_REVIEW', 'COMPLETENESS_REVIEW', 'REALISM_REVIEW', 'SYNTHESIS_REPORT');

-- CreateEnum
CREATE TYPE "EvaluationResultStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "EvaluationInteractionParticipantRole" AS ENUM ('EVALUATOR', 'EVALUATEE');

-- CreateEnum
CREATE TYPE "EvaluationEvidenceSource" AS ENUM ('EVALUATOR', 'EVALUATEE');

-- CreateEnum
CREATE TYPE "EvaluationEvidenceCategory" AS ENUM ('ACTIVITY', 'ACHIEVEMENT', 'OBSERVATION', 'OTHER');

-- CreateEnum
CREATE TYPE "EvaluationAiRunStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "EvaluationSelfAssessmentStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'ANALYZED');

-- CreateEnum
CREATE TYPE "AiStudioConversationPurpose" AS ENUM ('EVALUATION_SELF_ASSESSMENT_EVALUATEE', 'EVALUATION_ASSIGNMENT_SHARED_AI');

-- CreateEnum
CREATE TYPE "EvaluationAssignmentAiMessageRole" AS ENUM ('EVALUATEE', 'EVALUATOR', 'AI');

-- CreateEnum
CREATE TYPE "EvaluationFormResponseStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- CreateTable
CREATE TABLE "companies" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "region" "CompanyRegion" NOT NULL DEFAULT 'IRAN',
    "industry" TEXT NOT NULL,
    "sub_industry" TEXT,
    "industryStrategicGoals" TEXT,
    "industryMission" TEXT,
    "industryKpi" TEXT,
    "country" TEXT,
    "province" TEXT,
    "strategic_goals" TEXT,
    "mission" TEXT,
    "vision" TEXT,
    "kpi" TEXT,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "department_organizational_levels" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "department_organizational_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "parent_id" UUID,
    "organizational_level_id" UUID,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "mission" TEXT,
    "process" TEXT,
    "supplementary_description" TEXT,
    "manager_position_id" UUID,
    "is_sales_unit" BOOLEAN NOT NULL DEFAULT false,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "persons" (
    "id" UUID NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "father_name" TEXT,
    "national_code" TEXT,
    "birth_date" DATE,
    "phone" TEXT,
    "description" TEXT,
    "resume" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "persons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "employee_code" TEXT,
    "employment_type" "EmploymentType",
    "employment_status" "EmploymentStatus" NOT NULL DEFAULT 'ACTIVE',
    "hire_date" DATE,
    "termination_date" DATE,
    "contract_start_date" DATE,
    "contract_end_date" DATE,
    "work_email" TEXT,
    "work_phone" TEXT,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_educations" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "degree" "EducationDegree" NOT NULL,
    "field_of_study" TEXT,
    "institution" TEXT,
    "country" TEXT,
    "start_date" DATE,
    "end_date" DATE,
    "grade" TEXT,
    "description" TEXT,

    CONSTRAINT "employee_educations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_experiences" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "experience_type" "ExperienceType" NOT NULL,
    "company_name" TEXT,
    "job_title" TEXT NOT NULL,
    "start_date" DATE,
    "end_date" DATE,
    "responsibilities" TEXT,
    "achievements" TEXT,
    "is_current" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "employee_experiences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_trainings" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "level" TEXT,
    "duration" INTEGER,
    "certificate_type" "CertificateType" NOT NULL DEFAULT 'NONE',
    "date" DATE,

    CONSTRAINT "employee_trainings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_families" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "parent_id" UUID,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "job_families_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_levels" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "rank" INTEGER NOT NULL,
    "description" TEXT,

    CONSTRAINT "job_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "job_family_id" UUID,
    "job_level_id" UUID,
    "parent_job_id" UUID,
    "title" TEXT NOT NULL,
    "code" TEXT,
    "purpose" TEXT,
    "supplementary_description" TEXT,
    "employment_category" TEXT,
    "minimum_experience" INTEGER,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_career_paths" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "from_job_id" UUID NOT NULL,
    "to_job_id" UUID NOT NULL,
    "path_type" "JobCareerPathType" NOT NULL,
    "description" TEXT,
    "transition_conditions" TEXT,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "job_career_paths_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_career_path_competencies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "career_path_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "required_level_id" UUID NOT NULL,
    "importance" "RequirementImportance" NOT NULL DEFAULT 'IMPORTANT',
    "weight" DECIMAL(10,2),
    "description" TEXT,

    CONSTRAINT "job_career_path_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "positions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "department_id" UUID,
    "position_code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "purpose" TEXT,
    "description" TEXT,
    "position_type" "PositionType",
    "management_level" "ManagementLevel",
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "is_managerial" BOOLEAN NOT NULL DEFAULT false,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "positions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "position_job_requirements" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "required_experience" INTEGER,
    "allocation_percentage" DECIMAL(10,2),
    "description" TEXT,

    CONSTRAINT "position_job_requirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_job_assignments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "proficiency_level" "JobProficiencyLevel",
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',
    "description" TEXT,

    CONSTRAINT "employee_job_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_position_assignments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "work_department_id" UUID,
    "assignment_type" "AssignmentType" NOT NULL DEFAULT 'PRIMARY',
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "allocation_percentage" DECIMAL(10,2),
    "status" "AssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "cancellation_reason" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by_id" UUID,
    "deletion_reason" TEXT,
    "deleted_at" TIMESTAMP(3),
    "deleted_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_position_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "position_relations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "parent_position_id" UUID NOT NULL,
    "child_position_id" UUID NOT NULL,
    "relation_type" "PositionRelationType" NOT NULL DEFAULT 'MANAGERIAL',
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "is_primary" BOOLEAN NOT NULL DEFAULT true,
    "description" TEXT,
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "position_relations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "position_responsibilities" (
    "id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "importance" "ImportanceLevel" NOT NULL DEFAULT 'MEDIUM',
    "expected_result" TEXT,
    "measurement_method" TEXT,
    "weight" DECIMAL(10,2),
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "position_responsibilities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "position_authorities" (
    "id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "authority_type" "AuthorityType" NOT NULL,
    "limit_value" DECIMAL(18,4),
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "position_authorities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "position_conditions" (
    "id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "condition_type" "PositionConditionType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "minimum_value" TEXT,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER,

    CONSTRAINT "position_conditions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competency_categories" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "parent_id" UUID,
    "name" TEXT NOT NULL,
    "description" TEXT,

    CONSTRAINT "competency_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competencies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "category_id" UUID,
    "code" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "competency_type" "CompetencyType",
    "measurement_method" "CompetencyMeasurementMethod",
    "status" "ActiveStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competency_levels" (
    "id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "behavioral_indicators" JSONB,

    CONSTRAINT "competency_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_competencies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "required_level_id" UUID NOT NULL,
    "profile_id" UUID,
    "source" "EntityProfileContentSource" NOT NULL DEFAULT 'MANAGER',
    "status" "CompetencyLineStatus" NOT NULL DEFAULT 'DRAFT',
    "ai_run_id" UUID,
    "importance" "RequirementImportance" NOT NULL DEFAULT 'IMPORTANT',
    "weight" DECIMAL(10,2),
    "description" TEXT,
    "assessment_method" "CompetencyMeasurementMethod",

    CONSTRAINT "job_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "position_competencies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "required_level_id" UUID NOT NULL,
    "profile_id" UUID,
    "source" "EntityProfileContentSource" NOT NULL DEFAULT 'MANAGER',
    "status" "CompetencyLineStatus" NOT NULL DEFAULT 'DRAFT',
    "ai_run_id" UUID,
    "importance" "RequirementImportance" NOT NULL DEFAULT 'IMPORTANT',
    "weight" DECIMAL(10,2),
    "description" TEXT,
    "assessment_method" "CompetencyMeasurementMethod",

    CONSTRAINT "position_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_competencies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "expected_level_id" UUID NOT NULL,
    "profile_id" UUID,
    "source" "EntityProfileContentSource" NOT NULL DEFAULT 'MANAGER',
    "status" "CompetencyLineStatus" NOT NULL DEFAULT 'DRAFT',
    "importance" "RequirementImportance" NOT NULL DEFAULT 'IMPORTANT',
    "weight" DECIMAL(10,2),
    "description" TEXT,
    "assessment_method" "CompetencyMeasurementMethod",
    "ai_run_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "department_competencies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "expected_level_id" UUID NOT NULL,
    "profile_id" UUID,
    "source" "EntityProfileContentSource" NOT NULL DEFAULT 'MANAGER',
    "status" "CompetencyLineStatus" NOT NULL DEFAULT 'DRAFT',
    "importance" "RequirementImportance" NOT NULL DEFAULT 'IMPORTANT',
    "weight" DECIMAL(10,2),
    "description" TEXT,
    "assessment_method" "CompetencyMeasurementMethod",
    "ai_run_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "department_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "department_competency_propagations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "source_profile_id" UUID NOT NULL,
    "scope_mode" "DepartmentCompetencyPropagationScopeMode" NOT NULL,
    "include_future_positions" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" DATE,
    "effective_to" DATE,
    "status" "DepartmentCompetencyPropagationStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by" UUID,

    CONSTRAINT "department_competency_propagations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "department_competency_propagation_positions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "propagation_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "department_competency_propagation_positions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "person_competencies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "expected_level_id" UUID NOT NULL,
    "profile_id" UUID,
    "source" "EntityProfileContentSource" NOT NULL DEFAULT 'MANAGER',
    "status" "CompetencyLineStatus" NOT NULL DEFAULT 'DRAFT',
    "importance" "RequirementImportance" NOT NULL DEFAULT 'IMPORTANT',
    "weight" DECIMAL(10,2),
    "description" TEXT,
    "assessment_method" "CompetencyMeasurementMethod",
    "ai_run_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "person_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_competencies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "current_level_id" UUID NOT NULL,
    "assessment_date" DATE,
    "assessed_by" UUID,
    "evidence" TEXT,
    "source" "CompetencySource" NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',

    CONSTRAINT "employee_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_competency_history" (
    "id" UUID NOT NULL,
    "employee_competency_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "previous_level_id" UUID,
    "new_level_id" UUID NOT NULL,
    "changed_by" UUID,
    "change_reason" TEXT,
    "changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_competency_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competency_development_plans" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "current_level_id" UUID,
    "target_level_id" UUID NOT NULL,
    "development_action" TEXT,
    "training_id" UUID,
    "start_date" DATE,
    "due_date" DATE,
    "status" "PlanStatus" NOT NULL DEFAULT 'PLANNED',

    CONSTRAINT "competency_development_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_analyses" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "analysis_version" INTEGER NOT NULL DEFAULT 1,
    "analysis_method" "JobAnalysisMethod" NOT NULL,
    "status" "JobAnalysisStatus" NOT NULL DEFAULT 'DRAFT',
    "purpose" TEXT,
    "analyzed_by" UUID,
    "approved_by" UUID,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_analysis_tasks" (
    "id" UUID NOT NULL,
    "analysis_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "frequency" "TaskFrequency",
    "importance" INTEGER,
    "difficulty" INTEGER,
    "time_percentage" DECIMAL(10,2),
    "output" TEXT,

    CONSTRAINT "job_analysis_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_analysis_knowledge_skills" (
    "id" UUID NOT NULL,
    "analysis_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category" "KnowledgeSkillCategory" NOT NULL,
    "importance" INTEGER,
    "required_level" INTEGER,

    CONSTRAINT "job_analysis_knowledge_skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_analysis_tools" (
    "id" UUID NOT NULL,
    "analysis_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "proficiency_level" INTEGER,
    "importance" INTEGER,

    CONSTRAINT "job_analysis_tools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_analysis_work_conditions" (
    "id" UUID NOT NULL,
    "analysis_id" UUID NOT NULL,
    "condition_type" "WorkConditionType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "intensity" INTEGER,
    "frequency" TEXT,

    CONSTRAINT "job_analysis_work_conditions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_analysis_decision_authorities" (
    "id" UUID NOT NULL,
    "analysis_id" UUID NOT NULL,
    "decision_title" TEXT NOT NULL,
    "description" TEXT,
    "authority_level" INTEGER,
    "impact" "ImportanceLevel",

    CONSTRAINT "job_analysis_decision_authorities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_analysis_interactions" (
    "id" UUID NOT NULL,
    "analysis_id" UUID NOT NULL,
    "interaction_type" "InteractionType" NOT NULL,
    "target_title" TEXT NOT NULL,
    "purpose" TEXT,
    "frequency" "TaskFrequency",

    CONSTRAINT "job_analysis_interactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "company_id" UUID,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "description" TEXT,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "scope" "PermissionScope" NOT NULL DEFAULT 'COMPANY',

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "position_permissions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "scope" "PermissionScope" NOT NULL DEFAULT 'COMPANY',

    CONSTRAINT "position_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_company_roles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "company_id" UUID,
    "role_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_company_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_position_scopes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "department_id" UUID,
    "scope_type" "PositionScopeType" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_position_scopes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_studio_conversations" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "company_id" UUID,
    "evaluation_assignment_id" UUID,
    "purpose" "AiStudioConversationPurpose",
    "legacy_owner_id" UUID,
    "legacy_conversation_key" VARCHAR(128),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_studio_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_assignment_ai_messages" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sender_user_id" UUID,
    "sender_role" "EvaluationAssignmentAiMessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "response_blocks" JSONB,
    "human_message_id" UUID,
    "evaluation_ai_run_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_assignment_ai_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_definitions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "module" "WorkflowModule" NOT NULL,
    "description" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "workflow_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_steps" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "step_code" TEXT NOT NULL,
    "actor_type" "WorkflowActorType" NOT NULL,
    "sequence" INTEGER NOT NULL,
    "is_required" BOOLEAN NOT NULL DEFAULT true,
    "configuration" JSONB,

    CONSTRAINT "workflow_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_instances" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "reference_type" TEXT NOT NULL,
    "reference_id" UUID NOT NULL,
    "status" "WorkflowInstanceStatus" NOT NULL DEFAULT 'PENDING',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "workflow_instances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_tasks" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "instance_id" UUID NOT NULL,
    "step_id" UUID NOT NULL,
    "assigned_user_id" UUID,
    "assigned_employee_id" UUID,
    "task_type" "WorkflowTaskType" NOT NULL,
    "status" "WorkflowTaskStatus" NOT NULL DEFAULT 'PENDING',
    "due_date" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "workflow_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_task_history" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "changed_by_user_id" UUID,
    "changed_by_employee_id" UUID,
    "from_status" "WorkflowTaskStatus",
    "to_status" "WorkflowTaskStatus" NOT NULL,
    "action" TEXT NOT NULL,
    "comment" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_task_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "files" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "uploaded_by" UUID,
    "file_name" TEXT NOT NULL,
    "storage_path" TEXT NOT NULL,
    "mime_type" TEXT,
    "file_size" BIGINT,
    "checksum" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "notification_type" TEXT,
    "reference_type" TEXT,
    "reference_id" UUID,
    "dedupe_key" TEXT,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "company_id" UUID,
    "user_id" UUID,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID,
    "old_values" JSONB,
    "new_values" JSONB,
    "actor_role" TEXT,
    "outcome" TEXT NOT NULL DEFAULT 'SUCCESS',
    "error_code" TEXT,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entity_profiles" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "scope" "EntityProfileScope" NOT NULL,
    "content_source" "EntityProfileContentSource" NOT NULL DEFAULT 'MANAGER',
    "department_id" UUID,
    "position_id" UUID,
    "job_id" UUID,
    "employee_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "EntityProfileStatus" NOT NULL DEFAULT 'DRAFT',
    "effective_from" DATE,
    "effective_to" DATE,
    "created_by" UUID NOT NULL,
    "approved_by" UUID,
    "approved_at" TIMESTAMP(3),
    "activated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "entity_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entity_profile_sections" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "section_type" "EntityProfileSectionType" NOT NULL,
    "source" "EntityProfileContentSource" NOT NULL,
    "status" "EntityProfileSectionStatus" NOT NULL DEFAULT 'DRAFT',
    "summary" TEXT,
    "ai_run_id" UUID,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "entity_profile_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_runs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "scope" "EntityProfileScope" NOT NULL,
    "department_id" UUID,
    "position_id" UUID,
    "job_id" UUID,
    "employee_id" UUID,
    "entity_profile_id" UUID,
    "target_section" "AiRunTargetSection" NOT NULL,
    "status" "AiRunStatus" NOT NULL DEFAULT 'PENDING',
    "input_snapshot" JSONB NOT NULL,
    "input_hash" TEXT NOT NULL,
    "output" JSONB,
    "model" TEXT,
    "prompt_version" TEXT,
    "error" TEXT,
    "idempotency_key" TEXT,
    "requested_by" UUID NOT NULL,
    "approved_by" UUID,
    "applied_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_goal_definitions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kpi" VARCHAR(300),
    "measurement_method" TEXT,
    "measurement_type" "GoalMeasurementMethodType",
    "baseline_value" DECIMAL(18,4),
    "target_value" DECIMAL(18,4),
    "measurement_direction" "GoalMeasurementDirection",
    "unit" TEXT,
    "weight" DECIMAL(10,2),
    "priority" INTEGER,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "data_source" "GoalDataSourceType",
    "data_source_other" VARCHAR(500),
    "valid_from" DATE,
    "valid_to" DATE,
    "measurement_frequency" "GoalDefinitionMeasurementFrequency",
    "source" "EntityProfileContentSource" NOT NULL,
    "status" "PerformanceGoalDefinitionStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by" UUID NOT NULL,
    "approved_by" UUID,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "performance_goal_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_goal_definition_qualitative_criteria" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "definition_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "achievement_level" "GoalQualitativeAchievementLevel" NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "performance_goal_definition_qualitative_criteria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goal_alignments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "from_definition_id" UUID NOT NULL,
    "to_definition_id" UUID NOT NULL,
    "alignment_type" "GoalAlignmentType" NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goal_alignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_profiles" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_sections" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "subject" "ProfileSubject" NOT NULL,
    "kind" "ProfileSectionKind" NOT NULL,
    "job_assignment_id" UUID,
    "position_assignment_id" UUID,
    "completion_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "description" TEXT,
    "ai_analysis" JSONB,
    "ai_status" "ProfileAiStatus" NOT NULL DEFAULT 'PENDING',
    "ai_analyzed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "profile_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_performance_entries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "expected_result" TEXT,
    "actual_result" TEXT,
    "self_score" DECIMAL(10,2),
    "period_start" DATE,
    "period_end" DATE,
    "evidence_file_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profile_performance_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_competency_entries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "self_level_id" UUID NOT NULL,
    "evidence" TEXT,
    "source" "CompetencySource" NOT NULL DEFAULT 'SELF_DECLARED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profile_competency_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_external_contacts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "display_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "organization" VARCHAR(300),
    "phone" VARCHAR(50),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_external_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

-- CreateTable
CREATE TABLE "evaluation_cycles" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "cycle_number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "purpose" TEXT,
    "status" "EvaluationCycleStatus" NOT NULL DEFAULT 'DRAFT',
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "initial_ends_at" TIMESTAMP(3) NOT NULL,
    "during_ends_at" TIMESTAMP(3) NOT NULL,
    "final_ends_at" TIMESTAMP(3) NOT NULL,
    "form_template_by_relationship" JSONB,
    "created_by" UUID NOT NULL,
    "activated_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_assignments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "cycle_id" UUID NOT NULL,
    "relationship" "EvaluationRelationship",
    "status" "EvaluationAssignmentStatus" NOT NULL DEFAULT 'PENDING',
    "close_reason" "EvaluationCloseReason",
    "close_reason_detail" TEXT,
    "closed_at" TIMESTAMP(3),
    "evaluatee_employee_id" UUID NOT NULL,
    "evaluator_employee_id" UUID,
    "evaluator_external_contact_id" UUID,
    "org_snapshot" JSONB,
    "current_phase" "EvaluationPhaseKind",
    "goals_submitted_for_agreement_at" TIMESTAMP(3),
    "evaluatee_goals_approved_at" TIMESTAMP(3),
    "evaluator_goals_approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_assignment_phases" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "phase" "EvaluationPhaseKind" NOT NULL,
    "status" "EvaluationPhaseStatus" NOT NULL DEFAULT 'UPCOMING',
    "opens_at" TIMESTAMP(3) NOT NULL,
    "closes_at" TIMESTAMP(3) NOT NULL,
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_assignment_phases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_form_templates" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "relationship" "EvaluationRelationship",
    "title" TEXT NOT NULL DEFAULT 'قالب ارزیابی',
    "status" "EvaluationFormTemplateStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER,
    "source_template_id" UUID,
    "published_at" TIMESTAMP(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_form_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_form_questions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "question_type" "EvaluationFormQuestionType" NOT NULL,
    "prompt" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "config" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_form_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_form_snapshots" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "kind" "EvaluationFormSnapshotKind" NOT NULL,
    "form_source" "EvaluationFormSource" NOT NULL,
    "template_id" UUID,
    "template_version" INTEGER,
    "schema" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_form_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_ai_runs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "kind" "EvaluationAiRunKind" NOT NULL,
    "status" "EvaluationAiRunStatus" NOT NULL DEFAULT 'PENDING',
    "input_snapshot" JSONB NOT NULL,
    "output" JSONB,
    "model" TEXT,
    "prompt_version" TEXT,
    "error" TEXT,
    "idempotency_key" TEXT,
    "requested_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_ai_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_goals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "success_criteria" TEXT NOT NULL,
    "rating_scale" JSONB NOT NULL,
    "status" "EvaluationGoalStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_goal_revisions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "goal_id" UUID NOT NULL,
    "revision_no" INTEGER NOT NULL,
    "source" "EvaluationGoalRevisionSource" NOT NULL,
    "ai_run_id" UUID,
    "snapshot" JSONB NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_goal_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_self_assessments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "form_snapshot_id" UUID NOT NULL,
    "ai_run_id" UUID,
    "conversation_id" UUID,
    "analysis_ai_run_id" UUID,
    "status" "EvaluationSelfAssessmentStatus" NOT NULL DEFAULT 'DRAFT',
    "responses" JSONB NOT NULL DEFAULT '{}',
    "submitted_responses_snapshot" JSONB,
    "analysis_output" JSONB,
    "analysis_error" TEXT,
    "submitted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_self_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_form_responses" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "form_snapshot_id" UUID NOT NULL,
    "ai_run_id" UUID,
    "status" "EvaluationFormResponseStatus" NOT NULL DEFAULT 'DRAFT',
    "responses" JSONB NOT NULL DEFAULT '{}',
    "submitted_at" TIMESTAMP(3),
    "submitted_by_employee_id" UUID,
    "submitted_by_external_contact_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_form_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_interactions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "participant_role" "EvaluationInteractionParticipantRole" NOT NULL,
    "author_employee_id" UUID NOT NULL,
    "raw_content" TEXT NOT NULL,
    "processed_content" TEXT NOT NULL,
    "published_content" TEXT NOT NULL,
    "ai_run_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_interactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_evidence" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "source" "EvaluationEvidenceSource" NOT NULL,
    "category" "EvaluationEvidenceCategory" NOT NULL DEFAULT 'OTHER',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "file_id" UUID,
    "author_employee_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_agent_reports" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "ai_run_id" UUID NOT NULL,
    "agent_kind" "EvaluationAiRunKind" NOT NULL,
    "report" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_agent_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_results" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "status" "EvaluationResultStatus" NOT NULL DEFAULT 'DRAFT',
    "draft_snapshot" JSONB,
    "published_snapshot" JSONB,
    "synthesis_ai_run_id" UUID,
    "published_at" TIMESTAMP(3),
    "published_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "evaluation_results_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "department_organizational_levels_company_id_is_active_idx" ON "department_organizational_levels"("company_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "department_organizational_levels_company_id_code_key" ON "department_organizational_levels"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "department_organizational_levels_company_id_rank_key" ON "department_organizational_levels"("company_id", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "department_organizational_levels_id_company_id_key" ON "department_organizational_levels"("id", "company_id");

-- CreateIndex
CREATE INDEX "departments_company_id_status_idx" ON "departments"("company_id", "status");

-- CreateIndex
CREATE INDEX "departments_parent_id_company_id_idx" ON "departments"("parent_id", "company_id");

-- CreateIndex
CREATE INDEX "departments_manager_position_id_company_id_idx" ON "departments"("manager_position_id", "company_id");

-- CreateIndex
CREATE INDEX "departments_organizational_level_id_company_id_idx" ON "departments"("organizational_level_id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "departments_id_company_id_key" ON "departments"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "departments_company_id_code_key" ON "departments"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "persons_national_code_key" ON "persons"("national_code");

-- CreateIndex
CREATE UNIQUE INDEX "employees_person_id_key" ON "employees"("person_id");

-- CreateIndex
CREATE INDEX "employees_person_id_idx" ON "employees"("person_id");

-- CreateIndex
CREATE INDEX "employees_company_id_employment_status_idx" ON "employees"("company_id", "employment_status");

-- CreateIndex
CREATE UNIQUE INDEX "employees_id_company_id_key" ON "employees"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_employee_code_key" ON "employees"("company_id", "employee_code");

-- CreateIndex
CREATE INDEX "employee_educations_employee_id_start_date_idx" ON "employee_educations"("employee_id", "start_date");

-- CreateIndex
CREATE INDEX "employee_experiences_employee_id_start_date_idx" ON "employee_experiences"("employee_id", "start_date");

-- CreateIndex
CREATE INDEX "employee_trainings_employee_id_date_idx" ON "employee_trainings"("employee_id", "date");

-- CreateIndex
CREATE INDEX "job_families_parent_id_company_id_idx" ON "job_families"("parent_id", "company_id");

-- CreateIndex
CREATE INDEX "job_families_company_id_status_idx" ON "job_families"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "job_families_id_company_id_key" ON "job_families"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "job_families_company_id_code_key" ON "job_families"("company_id", "code");

-- CreateIndex
CREATE INDEX "job_levels_company_id_rank_idx" ON "job_levels"("company_id", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "job_levels_id_company_id_key" ON "job_levels"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "job_levels_company_id_code_key" ON "job_levels"("company_id", "code");

-- CreateIndex
CREATE INDEX "jobs_company_id_status_idx" ON "jobs"("company_id", "status");

-- CreateIndex
CREATE INDEX "jobs_job_family_id_company_id_idx" ON "jobs"("job_family_id", "company_id");

-- CreateIndex
CREATE INDEX "jobs_job_level_id_company_id_idx" ON "jobs"("job_level_id", "company_id");

-- CreateIndex
CREATE INDEX "jobs_parent_job_id_company_id_idx" ON "jobs"("parent_job_id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_id_company_id_key" ON "jobs"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_company_id_code_key" ON "jobs"("company_id", "code");

-- CreateIndex
CREATE INDEX "job_career_paths_company_id_status_idx" ON "job_career_paths"("company_id", "status");

-- CreateIndex
CREATE INDEX "job_career_paths_from_job_id_idx" ON "job_career_paths"("from_job_id");

-- CreateIndex
CREATE INDEX "job_career_paths_to_job_id_idx" ON "job_career_paths"("to_job_id");

-- CreateIndex
CREATE UNIQUE INDEX "job_career_paths_id_company_id_key" ON "job_career_paths"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "job_career_paths_company_id_from_job_id_to_job_id_path_type_key" ON "job_career_paths"("company_id", "from_job_id", "to_job_id", "path_type");

-- CreateIndex
CREATE INDEX "job_career_path_competencies_company_id_career_path_id_idx" ON "job_career_path_competencies"("company_id", "career_path_id");

-- CreateIndex
CREATE UNIQUE INDEX "job_career_path_competencies_career_path_id_competency_id_key" ON "job_career_path_competencies"("career_path_id", "competency_id");

-- CreateIndex
CREATE INDEX "positions_company_id_status_idx" ON "positions"("company_id", "status");

-- CreateIndex
CREATE INDEX "positions_department_id_status_idx" ON "positions"("department_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "positions_id_company_id_key" ON "positions"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "positions_company_id_position_code_key" ON "positions"("company_id", "position_code");

-- CreateIndex
CREATE INDEX "position_job_requirements_company_id_position_id_idx" ON "position_job_requirements"("company_id", "position_id");

-- CreateIndex
CREATE INDEX "position_job_requirements_company_id_position_id_job_id_val_idx" ON "position_job_requirements"("company_id", "position_id", "job_id", "valid_from");

-- CreateIndex
CREATE INDEX "position_job_requirements_job_id_idx" ON "position_job_requirements"("job_id");

-- CreateIndex
CREATE INDEX "employee_job_assignments_employee_id_is_primary_status_star_idx" ON "employee_job_assignments"("employee_id", "is_primary", "status", "start_date");

-- CreateIndex
CREATE INDEX "employee_job_assignments_job_id_status_idx" ON "employee_job_assignments"("job_id", "status");

-- CreateIndex
CREATE INDEX "employee_job_assignments_company_id_employee_id_status_idx" ON "employee_job_assignments"("company_id", "employee_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "employee_job_assignments_id_employee_id_company_id_key" ON "employee_job_assignments"("id", "employee_id", "company_id");

-- CreateIndex
CREATE INDEX "employee_position_assignments_employee_id_is_primary_status_idx" ON "employee_position_assignments"("employee_id", "is_primary", "status", "start_date");

-- CreateIndex
CREATE INDEX "employee_position_assignments_position_id_status_assignment_idx" ON "employee_position_assignments"("position_id", "status", "assignment_type", "start_date");

-- CreateIndex
CREATE INDEX "employee_position_assignments_company_id_employee_id_status_idx" ON "employee_position_assignments"("company_id", "employee_id", "status");

-- CreateIndex
CREATE INDEX "employee_position_assignments_company_id_employee_id_delete_idx" ON "employee_position_assignments"("company_id", "employee_id", "deleted_at");

-- CreateIndex
CREATE INDEX "employee_position_assignments_work_department_id_company_id_idx" ON "employee_position_assignments"("work_department_id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_position_assignments_id_employee_id_company_id_key" ON "employee_position_assignments"("id", "employee_id", "company_id");

-- CreateIndex
CREATE INDEX "position_relations_company_id_status_relation_type_idx" ON "position_relations"("company_id", "status", "relation_type");

-- CreateIndex
CREATE INDEX "position_relations_parent_position_id_status_idx" ON "position_relations"("parent_position_id", "status");

-- CreateIndex
CREATE INDEX "position_relations_child_position_id_is_primary_relation_ty_idx" ON "position_relations"("child_position_id", "is_primary", "relation_type", "status", "start_date");

-- CreateIndex
CREATE INDEX "position_responsibilities_position_id_status_idx" ON "position_responsibilities"("position_id", "status");

-- CreateIndex
CREATE INDEX "position_authorities_position_id_status_idx" ON "position_authorities"("position_id", "status");

-- CreateIndex
CREATE INDEX "position_conditions_position_id_idx" ON "position_conditions"("position_id");

-- CreateIndex
CREATE INDEX "competency_categories_company_id_parent_id_idx" ON "competency_categories"("company_id", "parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "competency_categories_id_company_id_key" ON "competency_categories"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "competency_categories_company_id_name_key" ON "competency_categories"("company_id", "name");

-- CreateIndex
CREATE INDEX "competencies_company_id_status_idx" ON "competencies"("company_id", "status");

-- CreateIndex
CREATE INDEX "competencies_category_id_company_id_idx" ON "competencies"("category_id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "competencies_id_company_id_key" ON "competencies"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "competencies_company_id_code_key" ON "competencies"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "competency_levels_competency_id_level_key" ON "competency_levels"("competency_id", "level");

-- CreateIndex
CREATE UNIQUE INDEX "competency_levels_id_competency_id_key" ON "competency_levels"("id", "competency_id");

-- CreateIndex
CREATE INDEX "job_competencies_company_id_job_id_idx" ON "job_competencies"("company_id", "job_id");

-- CreateIndex
CREATE INDEX "job_competencies_company_id_job_id_status_idx" ON "job_competencies"("company_id", "job_id", "status");

-- CreateIndex
CREATE INDEX "job_competencies_profile_id_status_idx" ON "job_competencies"("profile_id", "status");

-- CreateIndex
CREATE INDEX "job_competencies_competency_id_required_level_id_idx" ON "job_competencies"("competency_id", "required_level_id");

-- CreateIndex
CREATE INDEX "job_competencies_ai_run_id_idx" ON "job_competencies"("ai_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "job_competencies_job_id_competency_id_profile_id_key" ON "job_competencies"("job_id", "competency_id", "profile_id");

-- CreateIndex
CREATE INDEX "position_competencies_company_id_position_id_idx" ON "position_competencies"("company_id", "position_id");

-- CreateIndex
CREATE INDEX "position_competencies_company_id_position_id_status_idx" ON "position_competencies"("company_id", "position_id", "status");

-- CreateIndex
CREATE INDEX "position_competencies_profile_id_status_idx" ON "position_competencies"("profile_id", "status");

-- CreateIndex
CREATE INDEX "position_competencies_competency_id_required_level_id_idx" ON "position_competencies"("competency_id", "required_level_id");

-- CreateIndex
CREATE INDEX "position_competencies_ai_run_id_idx" ON "position_competencies"("ai_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "position_competencies_position_id_competency_id_profile_id_key" ON "position_competencies"("position_id", "competency_id", "profile_id");

-- CreateIndex
CREATE INDEX "company_competencies_competency_id_expected_level_id_idx" ON "company_competencies"("competency_id", "expected_level_id");

-- CreateIndex
CREATE INDEX "company_competencies_profile_id_status_idx" ON "company_competencies"("profile_id", "status");

-- CreateIndex
CREATE INDEX "company_competencies_ai_run_id_idx" ON "company_competencies"("ai_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_competencies_company_id_competency_id_profile_id_key" ON "company_competencies"("company_id", "competency_id", "profile_id");

-- CreateIndex
CREATE INDEX "department_competencies_company_id_department_id_idx" ON "department_competencies"("company_id", "department_id");

-- CreateIndex
CREATE INDEX "department_competencies_company_id_department_id_status_idx" ON "department_competencies"("company_id", "department_id", "status");

-- CreateIndex
CREATE INDEX "department_competencies_profile_id_status_idx" ON "department_competencies"("profile_id", "status");

-- CreateIndex
CREATE INDEX "department_competencies_competency_id_expected_level_id_idx" ON "department_competencies"("competency_id", "expected_level_id");

-- CreateIndex
CREATE INDEX "department_competencies_ai_run_id_idx" ON "department_competencies"("ai_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "department_competencies_department_id_competency_id_profile_key" ON "department_competencies"("department_id", "competency_id", "profile_id");

-- CreateIndex
CREATE INDEX "department_competency_propagations_company_id_department_id_idx" ON "department_competency_propagations"("company_id", "department_id", "status");

-- CreateIndex
CREATE INDEX "department_competency_propagations_company_id_source_profil_idx" ON "department_competency_propagations"("company_id", "source_profile_id", "status");

-- CreateIndex
CREATE INDEX "department_competency_propagations_company_id_status_scope__idx" ON "department_competency_propagations"("company_id", "status", "scope_mode");

-- CreateIndex
CREATE UNIQUE INDEX "department_competency_propagations_id_company_id_key" ON "department_competency_propagations"("id", "company_id");

-- CreateIndex
CREATE INDEX "department_competency_propagation_positions_company_id_posi_idx" ON "department_competency_propagation_positions"("company_id", "position_id");

-- CreateIndex
CREATE UNIQUE INDEX "department_competency_propagation_positions_propagation_id__key" ON "department_competency_propagation_positions"("propagation_id", "position_id");

-- CreateIndex
CREATE UNIQUE INDEX "department_competency_propagation_positions_id_company_id_key" ON "department_competency_propagation_positions"("id", "company_id");

-- CreateIndex
CREATE INDEX "person_competencies_company_id_employee_id_idx" ON "person_competencies"("company_id", "employee_id");

-- CreateIndex
CREATE INDEX "person_competencies_company_id_employee_id_status_idx" ON "person_competencies"("company_id", "employee_id", "status");

-- CreateIndex
CREATE INDEX "person_competencies_profile_id_status_idx" ON "person_competencies"("profile_id", "status");

-- CreateIndex
CREATE INDEX "person_competencies_competency_id_expected_level_id_idx" ON "person_competencies"("competency_id", "expected_level_id");

-- CreateIndex
CREATE INDEX "person_competencies_ai_run_id_idx" ON "person_competencies"("ai_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "person_competencies_employee_id_competency_id_profile_id_key" ON "person_competencies"("employee_id", "competency_id", "profile_id");

-- CreateIndex
CREATE INDEX "employee_competencies_company_id_employee_id_status_idx" ON "employee_competencies"("company_id", "employee_id", "status");

-- CreateIndex
CREATE INDEX "employee_competencies_assessed_by_idx" ON "employee_competencies"("assessed_by");

-- CreateIndex
CREATE INDEX "employee_competencies_competency_id_current_level_id_idx" ON "employee_competencies"("competency_id", "current_level_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_competencies_employee_id_competency_id_key" ON "employee_competencies"("employee_id", "competency_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_competencies_id_competency_id_key" ON "employee_competencies"("id", "competency_id");

-- CreateIndex
CREATE INDEX "employee_competency_history_employee_competency_id_changed__idx" ON "employee_competency_history"("employee_competency_id", "changed_at");

-- CreateIndex
CREATE INDEX "employee_competency_history_changed_by_idx" ON "employee_competency_history"("changed_by");

-- CreateIndex
CREATE INDEX "employee_competency_history_competency_id_new_level_id_idx" ON "employee_competency_history"("competency_id", "new_level_id");

-- CreateIndex
CREATE INDEX "competency_development_plans_company_id_employee_id_status_idx" ON "competency_development_plans"("company_id", "employee_id", "status");

-- CreateIndex
CREATE INDEX "competency_development_plans_competency_id_current_level_id_idx" ON "competency_development_plans"("competency_id", "current_level_id");

-- CreateIndex
CREATE INDEX "competency_development_plans_competency_id_target_level_id_idx" ON "competency_development_plans"("competency_id", "target_level_id");

-- CreateIndex
CREATE INDEX "job_analyses_company_id_status_idx" ON "job_analyses"("company_id", "status");

-- CreateIndex
CREATE INDEX "job_analyses_analyzed_by_idx" ON "job_analyses"("analyzed_by");

-- CreateIndex
CREATE INDEX "job_analyses_approved_by_idx" ON "job_analyses"("approved_by");

-- CreateIndex
CREATE UNIQUE INDEX "job_analyses_job_id_analysis_version_key" ON "job_analyses"("job_id", "analysis_version");

-- CreateIndex
CREATE INDEX "job_analysis_tasks_analysis_id_idx" ON "job_analysis_tasks"("analysis_id");

-- CreateIndex
CREATE INDEX "job_analysis_knowledge_skills_analysis_id_idx" ON "job_analysis_knowledge_skills"("analysis_id");

-- CreateIndex
CREATE INDEX "job_analysis_tools_analysis_id_idx" ON "job_analysis_tools"("analysis_id");

-- CreateIndex
CREATE INDEX "job_analysis_work_conditions_analysis_id_idx" ON "job_analysis_work_conditions"("analysis_id");

-- CreateIndex
CREATE INDEX "job_analysis_decision_authorities_analysis_id_idx" ON "job_analysis_decision_authorities"("analysis_id");

-- CreateIndex
CREATE INDEX "job_analysis_interactions_analysis_id_idx" ON "job_analysis_interactions"("analysis_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_person_id_key" ON "users"("person_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "roles_company_id_is_system_idx" ON "roles"("company_id", "is_system");

-- CreateIndex
CREATE UNIQUE INDEX "roles_company_id_code_key" ON "roles"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_role_id_permission_id_scope_key" ON "role_permissions"("role_id", "permission_id", "scope");

-- CreateIndex
CREATE INDEX "position_permissions_company_id_position_id_idx" ON "position_permissions"("company_id", "position_id");

-- CreateIndex
CREATE INDEX "position_permissions_permission_id_idx" ON "position_permissions"("permission_id");

-- CreateIndex
CREATE UNIQUE INDEX "position_permissions_position_id_permission_id_scope_key" ON "position_permissions"("position_id", "permission_id", "scope");

-- CreateIndex
CREATE INDEX "user_company_roles_user_id_company_id_idx" ON "user_company_roles"("user_id", "company_id");

-- CreateIndex
CREATE INDEX "user_company_roles_company_id_user_id_idx" ON "user_company_roles"("company_id", "user_id");

-- CreateIndex
CREATE INDEX "user_company_roles_role_id_idx" ON "user_company_roles"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_company_roles_user_id_company_id_role_id_key" ON "user_company_roles"("user_id", "company_id", "role_id");

-- CreateIndex
CREATE INDEX "user_position_scopes_company_id_user_id_idx" ON "user_position_scopes"("company_id", "user_id");

-- CreateIndex
CREATE INDEX "user_position_scopes_position_id_idx" ON "user_position_scopes"("position_id");

-- CreateIndex
CREATE INDEX "user_position_scopes_department_id_idx" ON "user_position_scopes"("department_id");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_expires_at_idx" ON "user_sessions"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "user_sessions_token_hash_idx" ON "user_sessions"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "ai_studio_conversations_legacy_owner_id_key" ON "ai_studio_conversations"("legacy_owner_id");

-- CreateIndex
CREATE INDEX "ai_studio_conversations_user_id_created_at_idx" ON "ai_studio_conversations"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_studio_conversations_company_id_evaluation_assignment_id_idx" ON "ai_studio_conversations"("company_id", "evaluation_assignment_id");

-- CreateIndex
CREATE UNIQUE INDEX "ai_studio_conversations_user_id_legacy_conversation_key_key" ON "ai_studio_conversations"("user_id", "legacy_conversation_key");

-- CreateIndex
CREATE UNIQUE INDEX "ai_studio_conversations_company_id_evaluation_assignment_id_key" ON "ai_studio_conversations"("company_id", "evaluation_assignment_id", "purpose");

-- CreateIndex
CREATE INDEX "evaluation_assignment_ai_messages_conversation_id_created_a_idx" ON "evaluation_assignment_ai_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "evaluation_assignment_ai_messages_assignment_id_company_id__idx" ON "evaluation_assignment_ai_messages"("assignment_id", "company_id", "created_at");

-- CreateIndex
CREATE INDEX "workflow_definitions_company_id_module_is_active_idx" ON "workflow_definitions"("company_id", "module", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_definitions_id_company_id_key" ON "workflow_definitions"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_steps_workflow_id_step_code_key" ON "workflow_steps"("workflow_id", "step_code");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_steps_workflow_id_sequence_key" ON "workflow_steps"("workflow_id", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_steps_id_workflow_id_company_id_key" ON "workflow_steps"("id", "workflow_id", "company_id");

-- CreateIndex
CREATE INDEX "workflow_instances_company_id_status_started_at_idx" ON "workflow_instances"("company_id", "status", "started_at");

-- CreateIndex
CREATE INDEX "workflow_instances_workflow_id_status_idx" ON "workflow_instances"("workflow_id", "status");

-- CreateIndex
CREATE INDEX "workflow_instances_reference_type_reference_id_idx" ON "workflow_instances"("reference_type", "reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_instances_id_workflow_id_company_id_key" ON "workflow_instances"("id", "workflow_id", "company_id");

-- CreateIndex
CREATE INDEX "workflow_tasks_assigned_user_id_status_idx" ON "workflow_tasks"("assigned_user_id", "status");

-- CreateIndex
CREATE INDEX "workflow_tasks_assigned_employee_id_status_idx" ON "workflow_tasks"("assigned_employee_id", "status");

-- CreateIndex
CREATE INDEX "workflow_tasks_instance_id_status_idx" ON "workflow_tasks"("instance_id", "status");

-- CreateIndex
CREATE INDEX "workflow_tasks_step_id_idx" ON "workflow_tasks"("step_id");

-- CreateIndex
CREATE INDEX "workflow_tasks_company_id_status_idx" ON "workflow_tasks"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_tasks_id_company_id_key" ON "workflow_tasks"("id", "company_id");

-- CreateIndex
CREATE INDEX "workflow_task_history_task_id_created_at_idx" ON "workflow_task_history"("task_id", "created_at");

-- CreateIndex
CREATE INDEX "workflow_task_history_company_id_created_at_idx" ON "workflow_task_history"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "workflow_task_history_changed_by_user_id_created_at_idx" ON "workflow_task_history"("changed_by_user_id", "created_at");

-- CreateIndex
CREATE INDEX "workflow_task_history_changed_by_employee_id_idx" ON "workflow_task_history"("changed_by_employee_id");

-- CreateIndex
CREATE INDEX "files_company_id_created_at_idx" ON "files"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "files_uploaded_by_idx" ON "files"("uploaded_by");

-- CreateIndex
CREATE UNIQUE INDEX "files_id_company_id_key" ON "files"("id", "company_id");

-- CreateIndex
CREATE INDEX "notifications_user_id_is_read_created_at_idx" ON "notifications"("user_id", "is_read", "created_at");

-- CreateIndex
CREATE INDEX "notifications_company_id_created_at_idx" ON "notifications"("company_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_company_user_dedupe_key" ON "notifications"("company_id", "user_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "audit_logs_company_id_entity_type_entity_id_created_at_idx" ON "audit_logs"("company_id", "entity_type", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_user_id_created_at_idx" ON "audit_logs"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_outcome_created_at_idx" ON "audit_logs"("outcome", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_created_at_idx" ON "audit_logs"("entity_type", "created_at");

-- CreateIndex
CREATE INDEX "entity_profiles_company_id_scope_content_source_status_idx" ON "entity_profiles"("company_id", "scope", "content_source", "status");

-- CreateIndex
CREATE INDEX "entity_profiles_company_id_department_id_status_idx" ON "entity_profiles"("company_id", "department_id", "status");

-- CreateIndex
CREATE INDEX "entity_profiles_company_id_position_id_status_idx" ON "entity_profiles"("company_id", "position_id", "status");

-- CreateIndex
CREATE INDEX "entity_profiles_company_id_job_id_status_idx" ON "entity_profiles"("company_id", "job_id", "status");

-- CreateIndex
CREATE INDEX "entity_profiles_company_id_employee_id_status_idx" ON "entity_profiles"("company_id", "employee_id", "status");

-- CreateIndex
CREATE INDEX "entity_profiles_created_by_idx" ON "entity_profiles"("created_by");

-- CreateIndex
CREATE INDEX "entity_profiles_approved_by_idx" ON "entity_profiles"("approved_by");

-- CreateIndex
CREATE UNIQUE INDEX "entity_profiles_id_company_id_key" ON "entity_profiles"("id", "company_id");

-- CreateIndex
CREATE INDEX "entity_profile_sections_profile_id_status_idx" ON "entity_profile_sections"("profile_id", "status");

-- CreateIndex
CREATE INDEX "entity_profile_sections_ai_run_id_idx" ON "entity_profile_sections"("ai_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "entity_profile_sections_profile_id_section_type_key" ON "entity_profile_sections"("profile_id", "section_type");

-- CreateIndex
CREATE UNIQUE INDEX "entity_profile_sections_id_company_id_key" ON "entity_profile_sections"("id", "company_id");

-- CreateIndex
CREATE INDEX "ai_runs_company_id_scope_status_idx" ON "ai_runs"("company_id", "scope", "status");

-- CreateIndex
CREATE INDEX "ai_runs_company_id_entity_profile_id_idx" ON "ai_runs"("company_id", "entity_profile_id");

-- CreateIndex
CREATE INDEX "ai_runs_requested_by_idx" ON "ai_runs"("requested_by");

-- CreateIndex
CREATE INDEX "ai_runs_approved_by_idx" ON "ai_runs"("approved_by");

-- CreateIndex
CREATE UNIQUE INDEX "ai_runs_id_company_id_key" ON "ai_runs"("id", "company_id");

-- CreateIndex
CREATE INDEX "performance_goal_definitions_profile_id_status_idx" ON "performance_goal_definitions"("profile_id", "status");

-- CreateIndex
CREATE INDEX "performance_goal_definitions_company_id_status_idx" ON "performance_goal_definitions"("company_id", "status");

-- CreateIndex
CREATE INDEX "performance_goal_definitions_profile_id_valid_from_valid_to_idx" ON "performance_goal_definitions"("profile_id", "valid_from", "valid_to");

-- CreateIndex
CREATE INDEX "performance_goal_definitions_created_by_idx" ON "performance_goal_definitions"("created_by");

-- CreateIndex
CREATE INDEX "performance_goal_definitions_approved_by_idx" ON "performance_goal_definitions"("approved_by");

-- CreateIndex
CREATE UNIQUE INDEX "performance_goal_definitions_id_company_id_key" ON "performance_goal_definitions"("id", "company_id");

-- CreateIndex
CREATE INDEX "performance_goal_definition_qualitative_criteria_company_id_idx" ON "performance_goal_definition_qualitative_criteria"("company_id", "definition_id");

-- CreateIndex
CREATE INDEX "performance_goal_definition_qualitative_criteria_definition_idx" ON "performance_goal_definition_qualitative_criteria"("definition_id", "sort_order");

-- CreateIndex
CREATE INDEX "goal_alignments_from_definition_id_idx" ON "goal_alignments"("from_definition_id");

-- CreateIndex
CREATE INDEX "goal_alignments_to_definition_id_idx" ON "goal_alignments"("to_definition_id");

-- CreateIndex
CREATE INDEX "goal_alignments_created_by_idx" ON "goal_alignments"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "goal_alignments_company_id_from_definition_id_to_definition_key" ON "goal_alignments"("company_id", "from_definition_id", "to_definition_id", "alignment_type");

-- CreateIndex
CREATE UNIQUE INDEX "employee_profiles_employee_id_key" ON "employee_profiles"("employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_profiles_employee_id_company_id_key" ON "employee_profiles"("employee_id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_profiles_id_company_id_employee_id_key" ON "employee_profiles"("id", "company_id", "employee_id");

-- CreateIndex
CREATE INDEX "profile_sections_profile_id_subject_kind_idx" ON "profile_sections"("profile_id", "subject", "kind");

-- CreateIndex
CREATE INDEX "profile_sections_job_assignment_id_idx" ON "profile_sections"("job_assignment_id");

-- CreateIndex
CREATE INDEX "profile_sections_position_assignment_id_idx" ON "profile_sections"("position_assignment_id");

-- CreateIndex
CREATE UNIQUE INDEX "profile_sections_id_company_id_employee_id_key" ON "profile_sections"("id", "company_id", "employee_id");

-- CreateIndex
CREATE INDEX "profile_performance_entries_section_id_idx" ON "profile_performance_entries"("section_id");

-- CreateIndex
CREATE INDEX "profile_performance_entries_evidence_file_id_idx" ON "profile_performance_entries"("evidence_file_id");

-- CreateIndex
CREATE INDEX "profile_competency_entries_competency_id_self_level_id_idx" ON "profile_competency_entries"("competency_id", "self_level_id");

-- CreateIndex
CREATE UNIQUE INDEX "profile_competency_entries_section_id_competency_id_key" ON "profile_competency_entries"("section_id", "competency_id");

-- CreateIndex
CREATE INDEX "evaluation_external_contacts_company_id_is_active_idx" ON "evaluation_external_contacts"("company_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_external_contacts_id_company_id_key" ON "evaluation_external_contacts"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_external_contacts_company_id_email_key" ON "evaluation_external_contacts"("company_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_external_access_grants_token_hash_key" ON "evaluation_external_access_grants"("token_hash");

-- CreateIndex
CREATE INDEX "evaluation_external_access_grants_company_id_assignment_id_idx" ON "evaluation_external_access_grants"("company_id", "assignment_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_external_access_grants_id_company_id_key" ON "evaluation_external_access_grants"("id", "company_id");

-- CreateIndex
CREATE INDEX "evaluation_cycles_company_id_status_start_date_idx" ON "evaluation_cycles"("company_id", "status", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_cycles_id_company_id_key" ON "evaluation_cycles"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_cycles_company_id_cycle_number_key" ON "evaluation_cycles"("company_id", "cycle_number");

-- CreateIndex
CREATE INDEX "evaluation_assignments_company_id_cycle_id_status_idx" ON "evaluation_assignments"("company_id", "cycle_id", "status");

-- CreateIndex
CREATE INDEX "evaluation_assignments_company_id_evaluator_employee_id_sta_idx" ON "evaluation_assignments"("company_id", "evaluator_employee_id", "status");

-- CreateIndex
CREATE INDEX "evaluation_assignments_company_id_evaluatee_employee_id_sta_idx" ON "evaluation_assignments"("company_id", "evaluatee_employee_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_assignments_id_company_id_key" ON "evaluation_assignments"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_assignments_cycle_evaluatee_evaluator_key" ON "evaluation_assignments"("company_id", "cycle_id", "evaluatee_employee_id", "evaluator_employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_assignments_cycle_evaluatee_external_key" ON "evaluation_assignments"("company_id", "cycle_id", "evaluatee_employee_id", "evaluator_external_contact_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_assignment_phases_id_company_id_key" ON "evaluation_assignment_phases"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_assignment_phases_company_id_assignment_id_phase_key" ON "evaluation_assignment_phases"("company_id", "assignment_id", "phase");

-- CreateIndex
CREATE INDEX "evaluation_form_templates_company_id_relationship_status_idx" ON "evaluation_form_templates"("company_id", "relationship", "status");

-- CreateIndex
CREATE INDEX "evaluation_form_templates_source_template_id_idx" ON "evaluation_form_templates"("source_template_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_form_templates_id_company_id_key" ON "evaluation_form_templates"("id", "company_id");

-- CreateIndex
CREATE INDEX "evaluation_form_questions_company_id_template_id_idx" ON "evaluation_form_questions"("company_id", "template_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_form_questions_id_company_id_key" ON "evaluation_form_questions"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_form_questions_company_id_template_id_sort_order_key" ON "evaluation_form_questions"("company_id", "template_id", "sort_order");

-- CreateIndex
CREATE INDEX "evaluation_form_snapshots_company_id_template_id_idx" ON "evaluation_form_snapshots"("company_id", "template_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_form_snapshots_id_company_id_key" ON "evaluation_form_snapshots"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_form_snapshots_company_id_assignment_id_kind_key" ON "evaluation_form_snapshots"("company_id", "assignment_id", "kind");

-- CreateIndex
CREATE INDEX "evaluation_ai_runs_company_id_assignment_id_kind_idx" ON "evaluation_ai_runs"("company_id", "assignment_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_ai_runs_id_company_id_key" ON "evaluation_ai_runs"("id", "company_id");

-- CreateIndex
CREATE INDEX "evaluation_goals_company_id_assignment_id_status_idx" ON "evaluation_goals"("company_id", "assignment_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_goals_id_company_id_key" ON "evaluation_goals"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_goals_company_id_assignment_id_sort_order_key" ON "evaluation_goals"("company_id", "assignment_id", "sort_order");

-- CreateIndex
CREATE INDEX "evaluation_goal_revisions_company_id_goal_id_idx" ON "evaluation_goal_revisions"("company_id", "goal_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_goal_revisions_id_company_id_key" ON "evaluation_goal_revisions"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_goal_revisions_company_id_goal_id_revision_no_key" ON "evaluation_goal_revisions"("company_id", "goal_id", "revision_no");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_self_assessments_id_company_id_key" ON "evaluation_self_assessments"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_self_assessments_assignment_id_company_id_key" ON "evaluation_self_assessments"("assignment_id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_self_assessments_form_snapshot_id_company_id_key" ON "evaluation_self_assessments"("form_snapshot_id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_self_assessments_analysis_ai_run_id_key" ON "evaluation_self_assessments"("analysis_ai_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_form_responses_id_company_id_key" ON "evaluation_form_responses"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_form_responses_assignment_id_company_id_key" ON "evaluation_form_responses"("assignment_id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_form_responses_form_snapshot_id_company_id_key" ON "evaluation_form_responses"("form_snapshot_id", "company_id");

-- CreateIndex
CREATE INDEX "evaluation_interactions_company_id_assignment_id_created_at_idx" ON "evaluation_interactions"("company_id", "assignment_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_interactions_id_company_id_key" ON "evaluation_interactions"("id", "company_id");

-- CreateIndex
CREATE INDEX "evaluation_evidence_company_id_assignment_id_created_at_idx" ON "evaluation_evidence"("company_id", "assignment_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_evidence_id_company_id_key" ON "evaluation_evidence"("id", "company_id");

-- CreateIndex
CREATE INDEX "evaluation_agent_reports_company_id_assignment_id_agent_kin_idx" ON "evaluation_agent_reports"("company_id", "assignment_id", "agent_kind");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_agent_reports_id_company_id_key" ON "evaluation_agent_reports"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_agent_reports_ai_run_id_company_id_key" ON "evaluation_agent_reports"("ai_run_id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_results_id_company_id_key" ON "evaluation_results"("id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "evaluation_results_assignment_id_company_id_key" ON "evaluation_results"("assignment_id", "company_id");

-- AddForeignKey
ALTER TABLE "department_organizational_levels" ADD CONSTRAINT "department_organizational_levels_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_parent_id_company_id_fkey" FOREIGN KEY ("parent_id", "company_id") REFERENCES "departments"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_organizational_level_id_company_id_fkey" FOREIGN KEY ("organizational_level_id", "company_id") REFERENCES "department_organizational_levels"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_manager_position_id_company_id_fkey" FOREIGN KEY ("manager_position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_educations" ADD CONSTRAINT "employee_educations_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_experiences" ADD CONSTRAINT "employee_experiences_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_trainings" ADD CONSTRAINT "employee_trainings_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_families" ADD CONSTRAINT "job_families_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_families" ADD CONSTRAINT "job_families_parent_id_company_id_fkey" FOREIGN KEY ("parent_id", "company_id") REFERENCES "job_families"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "job_levels" ADD CONSTRAINT "job_levels_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_job_family_id_company_id_fkey" FOREIGN KEY ("job_family_id", "company_id") REFERENCES "job_families"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_job_level_id_company_id_fkey" FOREIGN KEY ("job_level_id", "company_id") REFERENCES "job_levels"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_parent_job_id_company_id_fkey" FOREIGN KEY ("parent_job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "job_career_paths" ADD CONSTRAINT "job_career_paths_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_career_paths" ADD CONSTRAINT "job_career_paths_from_job_id_company_id_fkey" FOREIGN KEY ("from_job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "job_career_paths" ADD CONSTRAINT "job_career_paths_to_job_id_company_id_fkey" FOREIGN KEY ("to_job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "job_career_paths" ADD CONSTRAINT "job_career_paths_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_career_path_competencies" ADD CONSTRAINT "job_career_path_competencies_career_path_id_company_id_fkey" FOREIGN KEY ("career_path_id", "company_id") REFERENCES "job_career_paths"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "job_career_path_competencies" ADD CONSTRAINT "job_career_path_competencies_competency_id_company_id_fkey" FOREIGN KEY ("competency_id", "company_id") REFERENCES "competencies"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "job_career_path_competencies" ADD CONSTRAINT "job_career_path_competencies_required_level_id_competency__fkey" FOREIGN KEY ("required_level_id", "competency_id") REFERENCES "competency_levels"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "positions" ADD CONSTRAINT "positions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "positions" ADD CONSTRAINT "positions_department_id_company_id_fkey" FOREIGN KEY ("department_id", "company_id") REFERENCES "departments"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "position_job_requirements" ADD CONSTRAINT "position_job_requirements_position_id_company_id_fkey" FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "position_job_requirements" ADD CONSTRAINT "position_job_requirements_job_id_company_id_fkey" FOREIGN KEY ("job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_job_assignments" ADD CONSTRAINT "employee_job_assignments_employee_id_company_id_fkey" FOREIGN KEY ("employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_job_assignments" ADD CONSTRAINT "employee_job_assignments_job_id_company_id_fkey" FOREIGN KEY ("job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_position_assignments" ADD CONSTRAINT "employee_position_assignments_employee_id_company_id_fkey" FOREIGN KEY ("employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_position_assignments" ADD CONSTRAINT "employee_position_assignments_position_id_company_id_fkey" FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_position_assignments" ADD CONSTRAINT "employee_position_assignments_work_department_id_company_i_fkey" FOREIGN KEY ("work_department_id", "company_id") REFERENCES "departments"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_position_assignments" ADD CONSTRAINT "employee_position_assignments_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_position_assignments" ADD CONSTRAINT "employee_position_assignments_deleted_by_id_fkey" FOREIGN KEY ("deleted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "position_relations" ADD CONSTRAINT "position_relations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "position_relations" ADD CONSTRAINT "position_relations_parent_position_id_company_id_fkey" FOREIGN KEY ("parent_position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "position_relations" ADD CONSTRAINT "position_relations_child_position_id_company_id_fkey" FOREIGN KEY ("child_position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "position_responsibilities" ADD CONSTRAINT "position_responsibilities_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "positions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "position_authorities" ADD CONSTRAINT "position_authorities_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "positions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "position_conditions" ADD CONSTRAINT "position_conditions_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "positions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competency_categories" ADD CONSTRAINT "competency_categories_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competency_categories" ADD CONSTRAINT "competency_categories_parent_id_company_id_fkey" FOREIGN KEY ("parent_id", "company_id") REFERENCES "competency_categories"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "competencies" ADD CONSTRAINT "competencies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competencies" ADD CONSTRAINT "competencies_category_id_company_id_fkey" FOREIGN KEY ("category_id", "company_id") REFERENCES "competency_categories"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "competency_levels" ADD CONSTRAINT "competency_levels_competency_id_fkey" FOREIGN KEY ("competency_id") REFERENCES "competencies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_competencies" ADD CONSTRAINT "job_competencies_job_id_company_id_fkey" FOREIGN KEY ("job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "job_competencies" ADD CONSTRAINT "job_competencies_competency_id_company_id_fkey" FOREIGN KEY ("competency_id", "company_id") REFERENCES "competencies"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "job_competencies" ADD CONSTRAINT "job_competencies_required_level_id_competency_id_fkey" FOREIGN KEY ("required_level_id", "competency_id") REFERENCES "competency_levels"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "job_competencies" ADD CONSTRAINT "job_competencies_profile_id_company_id_fkey" FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "job_competencies" ADD CONSTRAINT "job_competencies_ai_run_id_company_id_fkey" FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "position_competencies" ADD CONSTRAINT "position_competencies_position_id_company_id_fkey" FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "position_competencies" ADD CONSTRAINT "position_competencies_competency_id_company_id_fkey" FOREIGN KEY ("competency_id", "company_id") REFERENCES "competencies"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "position_competencies" ADD CONSTRAINT "position_competencies_required_level_id_competency_id_fkey" FOREIGN KEY ("required_level_id", "competency_id") REFERENCES "competency_levels"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "position_competencies" ADD CONSTRAINT "position_competencies_profile_id_company_id_fkey" FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "position_competencies" ADD CONSTRAINT "position_competencies_ai_run_id_company_id_fkey" FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "company_competencies" ADD CONSTRAINT "company_competencies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_competencies" ADD CONSTRAINT "company_competencies_competency_id_company_id_fkey" FOREIGN KEY ("competency_id", "company_id") REFERENCES "competencies"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "company_competencies" ADD CONSTRAINT "company_competencies_expected_level_id_competency_id_fkey" FOREIGN KEY ("expected_level_id", "competency_id") REFERENCES "competency_levels"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "company_competencies" ADD CONSTRAINT "company_competencies_profile_id_company_id_fkey" FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "company_competencies" ADD CONSTRAINT "company_competencies_ai_run_id_company_id_fkey" FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "department_competencies" ADD CONSTRAINT "department_competencies_department_id_company_id_fkey" FOREIGN KEY ("department_id", "company_id") REFERENCES "departments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "department_competencies" ADD CONSTRAINT "department_competencies_competency_id_company_id_fkey" FOREIGN KEY ("competency_id", "company_id") REFERENCES "competencies"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "department_competencies" ADD CONSTRAINT "department_competencies_expected_level_id_competency_id_fkey" FOREIGN KEY ("expected_level_id", "competency_id") REFERENCES "competency_levels"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "department_competencies" ADD CONSTRAINT "department_competencies_profile_id_company_id_fkey" FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "department_competencies" ADD CONSTRAINT "department_competencies_ai_run_id_company_id_fkey" FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "department_competency_propagations" ADD CONSTRAINT "department_competency_propagations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_competency_propagations" ADD CONSTRAINT "department_competency_propagations_department_id_company_i_fkey" FOREIGN KEY ("department_id", "company_id") REFERENCES "departments"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "department_competency_propagations" ADD CONSTRAINT "department_competency_propagations_source_profile_id_compa_fkey" FOREIGN KEY ("source_profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "department_competency_propagations" ADD CONSTRAINT "department_competency_propagations_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_competency_propagations" ADD CONSTRAINT "department_competency_propagations_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_competency_propagation_positions" ADD CONSTRAINT "department_competency_propagation_positions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_competency_propagation_positions" ADD CONSTRAINT "department_competency_propagation_positions_propagation_id_fkey" FOREIGN KEY ("propagation_id", "company_id") REFERENCES "department_competency_propagations"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "department_competency_propagation_positions" ADD CONSTRAINT "department_competency_propagation_positions_position_id_co_fkey" FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "person_competencies" ADD CONSTRAINT "person_competencies_employee_id_company_id_fkey" FOREIGN KEY ("employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "person_competencies" ADD CONSTRAINT "person_competencies_competency_id_company_id_fkey" FOREIGN KEY ("competency_id", "company_id") REFERENCES "competencies"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "person_competencies" ADD CONSTRAINT "person_competencies_expected_level_id_competency_id_fkey" FOREIGN KEY ("expected_level_id", "competency_id") REFERENCES "competency_levels"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "person_competencies" ADD CONSTRAINT "person_competencies_profile_id_company_id_fkey" FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "person_competencies" ADD CONSTRAINT "person_competencies_ai_run_id_company_id_fkey" FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_competencies" ADD CONSTRAINT "employee_competencies_employee_id_company_id_fkey" FOREIGN KEY ("employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_competencies" ADD CONSTRAINT "employee_competencies_assessed_by_company_id_fkey" FOREIGN KEY ("assessed_by", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_competencies" ADD CONSTRAINT "employee_competencies_competency_id_company_id_fkey" FOREIGN KEY ("competency_id", "company_id") REFERENCES "competencies"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_competencies" ADD CONSTRAINT "employee_competencies_current_level_id_competency_id_fkey" FOREIGN KEY ("current_level_id", "competency_id") REFERENCES "competency_levels"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_competency_history" ADD CONSTRAINT "employee_competency_history_employee_competency_id_compete_fkey" FOREIGN KEY ("employee_competency_id", "competency_id") REFERENCES "employee_competencies"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_competency_history" ADD CONSTRAINT "employee_competency_history_previous_level_id_competency_i_fkey" FOREIGN KEY ("previous_level_id", "competency_id") REFERENCES "competency_levels"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_competency_history" ADD CONSTRAINT "employee_competency_history_new_level_id_competency_id_fkey" FOREIGN KEY ("new_level_id", "competency_id") REFERENCES "competency_levels"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_competency_history" ADD CONSTRAINT "employee_competency_history_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competency_development_plans" ADD CONSTRAINT "competency_development_plans_employee_id_company_id_fkey" FOREIGN KEY ("employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "competency_development_plans" ADD CONSTRAINT "competency_development_plans_competency_id_company_id_fkey" FOREIGN KEY ("competency_id", "company_id") REFERENCES "competencies"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "competency_development_plans" ADD CONSTRAINT "competency_development_plans_current_level_id_competency_i_fkey" FOREIGN KEY ("current_level_id", "competency_id") REFERENCES "competency_levels"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "competency_development_plans" ADD CONSTRAINT "competency_development_plans_target_level_id_competency_id_fkey" FOREIGN KEY ("target_level_id", "competency_id") REFERENCES "competency_levels"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "job_analyses" ADD CONSTRAINT "job_analyses_job_id_company_id_fkey" FOREIGN KEY ("job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "job_analyses" ADD CONSTRAINT "job_analyses_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_analyses" ADD CONSTRAINT "job_analyses_analyzed_by_fkey" FOREIGN KEY ("analyzed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_analyses" ADD CONSTRAINT "job_analyses_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_analysis_tasks" ADD CONSTRAINT "job_analysis_tasks_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "job_analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_analysis_knowledge_skills" ADD CONSTRAINT "job_analysis_knowledge_skills_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "job_analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_analysis_tools" ADD CONSTRAINT "job_analysis_tools_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "job_analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_analysis_work_conditions" ADD CONSTRAINT "job_analysis_work_conditions_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "job_analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_analysis_decision_authorities" ADD CONSTRAINT "job_analysis_decision_authorities_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "job_analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_analysis_interactions" ADD CONSTRAINT "job_analysis_interactions_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "job_analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "position_permissions" ADD CONSTRAINT "position_permissions_position_id_company_id_fkey" FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "position_permissions" ADD CONSTRAINT "position_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_company_roles" ADD CONSTRAINT "user_company_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_company_roles" ADD CONSTRAINT "user_company_roles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_company_roles" ADD CONSTRAINT "user_company_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_position_scopes" ADD CONSTRAINT "user_position_scopes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_position_scopes" ADD CONSTRAINT "user_position_scopes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_position_scopes" ADD CONSTRAINT "user_position_scopes_position_id_company_id_fkey" FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_position_scopes" ADD CONSTRAINT "user_position_scopes_department_id_company_id_fkey" FOREIGN KEY ("department_id", "company_id") REFERENCES "departments"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_studio_conversations" ADD CONSTRAINT "ai_studio_conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_studio_conversations" ADD CONSTRAINT "ai_studio_conversations_legacy_owner_id_fkey" FOREIGN KEY ("legacy_owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_assignment_ai_messages" ADD CONSTRAINT "evaluation_assignment_ai_messages_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_assignment_ai_messages" ADD CONSTRAINT "evaluation_assignment_ai_messages_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_assignment_ai_messages" ADD CONSTRAINT "evaluation_assignment_ai_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_studio_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_assignment_ai_messages" ADD CONSTRAINT "evaluation_assignment_ai_messages_sender_user_id_fkey" FOREIGN KEY ("sender_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_assignment_ai_messages" ADD CONSTRAINT "evaluation_assignment_ai_messages_human_message_id_fkey" FOREIGN KEY ("human_message_id") REFERENCES "evaluation_assignment_ai_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_definitions" ADD CONSTRAINT "workflow_definitions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_steps" ADD CONSTRAINT "workflow_steps_workflow_id_company_id_fkey" FOREIGN KEY ("workflow_id", "company_id") REFERENCES "workflow_definitions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "workflow_instances" ADD CONSTRAINT "workflow_instances_workflow_id_company_id_fkey" FOREIGN KEY ("workflow_id", "company_id") REFERENCES "workflow_definitions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "workflow_tasks" ADD CONSTRAINT "workflow_tasks_instance_id_workflow_id_company_id_fkey" FOREIGN KEY ("instance_id", "workflow_id", "company_id") REFERENCES "workflow_instances"("id", "workflow_id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "workflow_tasks" ADD CONSTRAINT "workflow_tasks_step_id_workflow_id_company_id_fkey" FOREIGN KEY ("step_id", "workflow_id", "company_id") REFERENCES "workflow_steps"("id", "workflow_id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "workflow_tasks" ADD CONSTRAINT "workflow_tasks_assigned_user_id_fkey" FOREIGN KEY ("assigned_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_tasks" ADD CONSTRAINT "workflow_tasks_assigned_employee_id_company_id_fkey" FOREIGN KEY ("assigned_employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "workflow_task_history" ADD CONSTRAINT "workflow_task_history_task_id_company_id_fkey" FOREIGN KEY ("task_id", "company_id") REFERENCES "workflow_tasks"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "workflow_task_history" ADD CONSTRAINT "workflow_task_history_changed_by_user_id_fkey" FOREIGN KEY ("changed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_task_history" ADD CONSTRAINT "workflow_task_history_changed_by_employee_id_company_id_fkey" FOREIGN KEY ("changed_by_employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "files" ADD CONSTRAINT "files_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "files" ADD CONSTRAINT "files_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_department_id_company_id_fkey" FOREIGN KEY ("department_id", "company_id") REFERENCES "departments"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_position_id_company_id_fkey" FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_job_id_company_id_fkey" FOREIGN KEY ("job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_employee_id_company_id_fkey" FOREIGN KEY ("employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entity_profiles" ADD CONSTRAINT "entity_profiles_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entity_profile_sections" ADD CONSTRAINT "entity_profile_sections_profile_id_company_id_fkey" FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entity_profile_sections" ADD CONSTRAINT "entity_profile_sections_ai_run_id_company_id_fkey" FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_department_id_company_id_fkey" FOREIGN KEY ("department_id", "company_id") REFERENCES "departments"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_position_id_company_id_fkey" FOREIGN KEY ("position_id", "company_id") REFERENCES "positions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_job_id_company_id_fkey" FOREIGN KEY ("job_id", "company_id") REFERENCES "jobs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_employee_id_company_id_fkey" FOREIGN KEY ("employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_entity_profile_id_company_id_fkey" FOREIGN KEY ("entity_profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_goal_definitions" ADD CONSTRAINT "performance_goal_definitions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_goal_definitions" ADD CONSTRAINT "performance_goal_definitions_profile_id_company_id_fkey" FOREIGN KEY ("profile_id", "company_id") REFERENCES "entity_profiles"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "performance_goal_definitions" ADD CONSTRAINT "performance_goal_definitions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_goal_definitions" ADD CONSTRAINT "performance_goal_definitions_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_goal_definition_qualitative_criteria" ADD CONSTRAINT "performance_goal_definition_qualitative_criteria_company_i_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_goal_definition_qualitative_criteria" ADD CONSTRAINT "performance_goal_definition_qualitative_criteria_definitio_fkey" FOREIGN KEY ("definition_id", "company_id") REFERENCES "performance_goal_definitions"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "goal_alignments" ADD CONSTRAINT "goal_alignments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goal_alignments" ADD CONSTRAINT "goal_alignments_from_definition_id_company_id_fkey" FOREIGN KEY ("from_definition_id", "company_id") REFERENCES "performance_goal_definitions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "goal_alignments" ADD CONSTRAINT "goal_alignments_to_definition_id_company_id_fkey" FOREIGN KEY ("to_definition_id", "company_id") REFERENCES "performance_goal_definitions"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "goal_alignments" ADD CONSTRAINT "goal_alignments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_employee_id_company_id_fkey" FOREIGN KEY ("employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "profile_sections" ADD CONSTRAINT "profile_sections_profile_id_company_id_employee_id_fkey" FOREIGN KEY ("profile_id", "company_id", "employee_id") REFERENCES "employee_profiles"("id", "company_id", "employee_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "profile_sections" ADD CONSTRAINT "profile_sections_job_assignment_id_employee_id_company_id_fkey" FOREIGN KEY ("job_assignment_id", "employee_id", "company_id") REFERENCES "employee_job_assignments"("id", "employee_id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "profile_sections" ADD CONSTRAINT "profile_sections_position_assignment_id_employee_id_compan_fkey" FOREIGN KEY ("position_assignment_id", "employee_id", "company_id") REFERENCES "employee_position_assignments"("id", "employee_id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "profile_performance_entries" ADD CONSTRAINT "profile_performance_entries_section_id_company_id_employee_fkey" FOREIGN KEY ("section_id", "company_id", "employee_id") REFERENCES "profile_sections"("id", "company_id", "employee_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "profile_performance_entries" ADD CONSTRAINT "profile_performance_entries_evidence_file_id_company_id_fkey" FOREIGN KEY ("evidence_file_id", "company_id") REFERENCES "files"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "profile_competency_entries" ADD CONSTRAINT "profile_competency_entries_section_id_company_id_employee__fkey" FOREIGN KEY ("section_id", "company_id", "employee_id") REFERENCES "profile_sections"("id", "company_id", "employee_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "profile_competency_entries" ADD CONSTRAINT "profile_competency_entries_competency_id_company_id_fkey" FOREIGN KEY ("competency_id", "company_id") REFERENCES "competencies"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "profile_competency_entries" ADD CONSTRAINT "profile_competency_entries_self_level_id_competency_id_fkey" FOREIGN KEY ("self_level_id", "competency_id") REFERENCES "competency_levels"("id", "competency_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_external_contacts" ADD CONSTRAINT "evaluation_external_contacts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_external_access_grants" ADD CONSTRAINT "evaluation_external_access_grants_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_external_access_grants" ADD CONSTRAINT "evaluation_external_access_grants_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_external_access_grants" ADD CONSTRAINT "evaluation_external_access_grants_external_contact_id_comp_fkey" FOREIGN KEY ("external_contact_id", "company_id") REFERENCES "evaluation_external_contacts"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_external_access_grants" ADD CONSTRAINT "evaluation_external_access_grants_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_cycles" ADD CONSTRAINT "evaluation_cycles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_cycles" ADD CONSTRAINT "evaluation_cycles_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_assignments" ADD CONSTRAINT "evaluation_assignments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_assignments" ADD CONSTRAINT "evaluation_assignments_cycle_id_company_id_fkey" FOREIGN KEY ("cycle_id", "company_id") REFERENCES "evaluation_cycles"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_assignments" ADD CONSTRAINT "evaluation_assignments_evaluatee_employee_id_company_id_fkey" FOREIGN KEY ("evaluatee_employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_assignments" ADD CONSTRAINT "evaluation_assignments_evaluator_employee_id_company_id_fkey" FOREIGN KEY ("evaluator_employee_id", "company_id") REFERENCES "employees"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_assignments" ADD CONSTRAINT "evaluation_assignments_evaluator_external_contact_id_compa_fkey" FOREIGN KEY ("evaluator_external_contact_id", "company_id") REFERENCES "evaluation_external_contacts"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_assignment_phases" ADD CONSTRAINT "evaluation_assignment_phases_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_assignment_phases" ADD CONSTRAINT "evaluation_assignment_phases_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_form_templates" ADD CONSTRAINT "evaluation_form_templates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_form_templates" ADD CONSTRAINT "evaluation_form_templates_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_form_templates" ADD CONSTRAINT "evaluation_form_templates_source_template_id_fkey" FOREIGN KEY ("source_template_id") REFERENCES "evaluation_form_templates"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_form_questions" ADD CONSTRAINT "evaluation_form_questions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_form_questions" ADD CONSTRAINT "evaluation_form_questions_template_id_company_id_fkey" FOREIGN KEY ("template_id", "company_id") REFERENCES "evaluation_form_templates"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_form_snapshots" ADD CONSTRAINT "evaluation_form_snapshots_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_form_snapshots" ADD CONSTRAINT "evaluation_form_snapshots_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_form_snapshots" ADD CONSTRAINT "evaluation_form_snapshots_template_id_company_id_fkey" FOREIGN KEY ("template_id", "company_id") REFERENCES "evaluation_form_templates"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_ai_runs" ADD CONSTRAINT "evaluation_ai_runs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_ai_runs" ADD CONSTRAINT "evaluation_ai_runs_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_ai_runs" ADD CONSTRAINT "evaluation_ai_runs_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_goals" ADD CONSTRAINT "evaluation_goals_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_goals" ADD CONSTRAINT "evaluation_goals_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_goal_revisions" ADD CONSTRAINT "evaluation_goal_revisions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_goal_revisions" ADD CONSTRAINT "evaluation_goal_revisions_goal_id_company_id_fkey" FOREIGN KEY ("goal_id", "company_id") REFERENCES "evaluation_goals"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_goal_revisions" ADD CONSTRAINT "evaluation_goal_revisions_ai_run_id_company_id_fkey" FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "evaluation_ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_goal_revisions" ADD CONSTRAINT "evaluation_goal_revisions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_self_assessments" ADD CONSTRAINT "evaluation_self_assessments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_self_assessments" ADD CONSTRAINT "evaluation_self_assessments_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_self_assessments" ADD CONSTRAINT "evaluation_self_assessments_form_snapshot_id_company_id_fkey" FOREIGN KEY ("form_snapshot_id", "company_id") REFERENCES "evaluation_form_snapshots"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_self_assessments" ADD CONSTRAINT "evaluation_self_assessments_ai_run_id_company_id_fkey" FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "evaluation_ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_self_assessments" ADD CONSTRAINT "evaluation_self_assessments_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_studio_conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_self_assessments" ADD CONSTRAINT "evaluation_self_assessments_analysis_ai_run_id_company_id_fkey" FOREIGN KEY ("analysis_ai_run_id", "company_id") REFERENCES "evaluation_ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_form_responses" ADD CONSTRAINT "evaluation_form_responses_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_form_responses" ADD CONSTRAINT "evaluation_form_responses_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_form_responses" ADD CONSTRAINT "evaluation_form_responses_form_snapshot_id_company_id_fkey" FOREIGN KEY ("form_snapshot_id", "company_id") REFERENCES "evaluation_form_snapshots"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_form_responses" ADD CONSTRAINT "evaluation_form_responses_ai_run_id_company_id_fkey" FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "evaluation_ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_form_responses" ADD CONSTRAINT "evaluation_form_responses_submitted_by_external_contact_id_fkey" FOREIGN KEY ("submitted_by_external_contact_id", "company_id") REFERENCES "evaluation_external_contacts"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_interactions" ADD CONSTRAINT "evaluation_interactions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_interactions" ADD CONSTRAINT "evaluation_interactions_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_interactions" ADD CONSTRAINT "evaluation_interactions_ai_run_id_company_id_fkey" FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "evaluation_ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_evidence" ADD CONSTRAINT "evaluation_evidence_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_evidence" ADD CONSTRAINT "evaluation_evidence_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_evidence" ADD CONSTRAINT "evaluation_evidence_file_id_company_id_fkey" FOREIGN KEY ("file_id", "company_id") REFERENCES "files"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_agent_reports" ADD CONSTRAINT "evaluation_agent_reports_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_agent_reports" ADD CONSTRAINT "evaluation_agent_reports_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_agent_reports" ADD CONSTRAINT "evaluation_agent_reports_ai_run_id_company_id_fkey" FOREIGN KEY ("ai_run_id", "company_id") REFERENCES "evaluation_ai_runs"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_results" ADD CONSTRAINT "evaluation_results_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_results" ADD CONSTRAINT "evaluation_results_assignment_id_company_id_fkey" FOREIGN KEY ("assignment_id", "company_id") REFERENCES "evaluation_assignments"("id", "company_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_results" ADD CONSTRAINT "evaluation_results_synthesis_ai_run_id_company_id_fkey" FOREIGN KEY ("synthesis_ai_run_id", "company_id") REFERENCES "evaluation_ai_runs"("id", "company_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "evaluation_results" ADD CONSTRAINT "evaluation_results_published_by_fkey" FOREIGN KEY ("published_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
