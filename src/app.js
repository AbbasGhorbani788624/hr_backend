import Fastify, { LogController } from "fastify";
import prismaPlugin from "./plugins/prisma.js";
import jwtPlugin from "./plugins/jwt.js";
import cookiePlugin from "./plugins/cookie.js";
import corsPlugin from "./plugins/cors.js";
import helmetPlugin from "./plugins/helmet.js";
import multipartPlugin from "./plugins/multipart.js";
import staticPlugin from "./plugins/static.js";
import authRoutes from "./modules/auth/auth.route.js";
import superAdminRoutes from "./modules/super-admin/super-admin.routes.js";
import companyProfileRoutes from "./modules/company-profile/companyProfile.route.js";
import employeeRoutes from "./modules/employee/employee.route.js";
import employeePersonCollectionsRoutes from "./modules/employee/employee-person-collections.routes.js";
import competencyRoutes from "./modules/competencies/competency.routes.js";
import competencyCategoryRoutes from "./modules/competency-categories/competency-category.routes.js";
import competencyLevelRoutes from "./modules/competency-levels/competencyLevel.routes.js";
import positionRoutes from "./modules/positions/position.routes.js";
import jobRoutes from "./modules/jobs/job.routes.js";
import jobLevelRoutes from "./modules/jobs/job-level.routes.js";
import jobFamilyRoutes from "./modules/jobs/job-family.routes.js";
import jobCareerPathRoutes from "./modules/jobs/job-career-path.routes.js";
import personProfileRoutes from "./modules/person-profile/personProfile.routes.js";
import personProfileInsightsRoutes from "./modules/person-profile/person-profile-insights.routes.js";
import positionAssignmentRoutes from "./modules/position-assignments/position-assignment.routes.js";
import goalDefinitionRoutes from "./modules/goal-definitions/goal-definition.routes.js";
import entityProfileRoutes from "./modules/entity-profile/entity-profile.routes.js";
import departmentRoutes from "./modules/departments/department.routes.js";
import roleRoutes from "./modules/rbac/role.routes.js";
import profileResolutionRoutes from "./modules/profile-resolution/profile-resolution.routes.js";
import employeeCompetencyRoutes from "./modules/employee-competencies/employee-competency.routes.js";
import employeeAssignmentAdminRoutes from "./modules/employee-assignments/employee-assignment.admin.routes.js";
import departmentCompetencyPropagationRoutes from "./modules/competency-propagation/department-competency-propagation.routes.js";
import competencyEffectiveRoutes from "./modules/competency-effective/competency-effective.routes.js";
import auditLogRoutes from "./modules/audit-log/audit-log.routes.js";
import orgStructureRoutes from "./modules/org-structure/org-structure.routes.js";
import orgStructureVersionRoutes from "./modules/org-structure-version/org-structure-version.routes.js";
import aiStudioRoutes from "./modules/ai-studio/chat.routes.js";
import evaluationRoutes from "./modules/evaluations/evaluation.routes.js";
import notificationRoutes from "./modules/notifications/notification.routes.js";
import tenantHomeRoutes from "./modules/tenant-home/tenant-home.routes.js";
import evaluationExternalAccessRoutes from "./modules/evaluations/evaluation-external-access.routes.js";
import authPlugin from "./plugins/auth.js";
import rateLimit from "@fastify/rate-limit";
import { tryMapPrismaError } from "./errors/prisma-errors.js";

// import redisPlugin from "./plugins/redis.js";

/** پیش‌فرض `warn`: بدون لاگ هر درخواست و بدون `info` (مثل Server listening). برای جزئیات: `LOG_LEVEL=info` */
const logLevel = process.env.LOG_LEVEL ?? "warn";

const app = Fastify({
  logger: { level: logLevel },
  logController: new LogController({ disableRequestLogging: true }),
  trustProxy: 0,
});

// Plugins

await app.register(cookiePlugin);
await app.register(corsPlugin);
await app.register(helmetPlugin);
await app.register(jwtPlugin);
await app.register(prismaPlugin);

await app.register(authPlugin);

await app.register(multipartPlugin);
await app.register(staticPlugin);

await app.register(rateLimit, {
  global: false,
});
// Health check
app.get("/health", async () => {
  return {
    status: "ok",
  };
});

await app.register(authRoutes, {
  prefix: "/api/auth",
});

await app.register(aiStudioRoutes, {
  prefix: "/api",
});

await app.register(superAdminRoutes);

await app.register(companyProfileRoutes, {
  prefix: "/api/company",
});

await app.register(employeeRoutes, {
  prefix: "/api/companies/:companyId/employees",
});

await app.register(competencyRoutes, {
  prefix: "/api/companies/:companyId/competencies",
});

await app.register(competencyCategoryRoutes, {
  prefix: "/api/company/competency-categories",
});

await app.register(competencyLevelRoutes, {
  prefix: "/api/company/competencies/:id/levels",
});

await app.register(positionRoutes, {
  prefix: "/api/company/positions",
});

await app.register(positionAssignmentRoutes, {
  prefix: "/api/company/position-assignments",
});

await app.register(jobRoutes, {
  prefix: "/api/company/jobs",
});

await app.register(jobLevelRoutes, {
  prefix: "/api/company/job-levels",
});

await app.register(jobFamilyRoutes, {
  prefix: "/api/company/job-families",
});

await app.register(jobCareerPathRoutes, {
  prefix: "/api/company/job-career-paths",
});

await app.register(personProfileInsightsRoutes, {
  prefix: "/api/me/profile",
});

await app.register(personProfileRoutes, {
  prefix: "/api/me/profile/person",
});

await app.register(notificationRoutes, {
  prefix: "/api/me",
});

await app.register(goalDefinitionRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(evaluationRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(tenantHomeRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(evaluationExternalAccessRoutes, {
  prefix: "/api/evaluation/external",
});

await app.register(entityProfileRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(departmentRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(roleRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(profileResolutionRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(employeeCompetencyRoutes, {
  prefix: "/api/companies/:companyId/employee-competencies",
});

await app.register(employeeAssignmentAdminRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(employeePersonCollectionsRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(departmentCompetencyPropagationRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(competencyEffectiveRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(orgStructureRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(orgStructureVersionRoutes, {
  prefix: "/api/companies/:companyId",
});

await app.register(auditLogRoutes, {
  prefix: "/api/companies/:companyId",
});

app.setErrorHandler((error, request, reply) => {
  request.log.error(error);

  if (
    error.code === "FST_REQ_FILE_TOO_LARGE" ||
    error.code === "FILE_TOO_LARGE"
  ) {
    return reply.code(413).send({
      success: false,

      message: "حجم فایل بیشتر از حد مجاز است",
    });
  }

  if (error.name === "ValidationError") {
    return reply.code(422).send({
      success: false,

      message: "خطا در اعتبارسنجی",

      errors: error.errors,
    });
  }

  if (error.code === "FST_ERR_VALIDATION") {
    request.log.warn(
      {
        validationContext: error.validationContext,
        validation: error.validation,
      },
      "Request schema validation failed",
    );

    return reply.code(400).send({
      success: false,
      message:
        "برخی فیلدهای درخواست کامل یا صحیح نیست. لطفاً ورودی‌ها را بررسی و دوباره ارسال کنید.",
      code: "VALIDATION_ERROR",
    });
  }

  if (error.statusCode) {
    return reply.code(error.statusCode).send({
      success: false,

      message: error.message,

      code: error.code,

      ...(error.details && typeof error.details === "object"
        ? error.details
        : error.details
          ? { details: error.details }
          : {}),
    });
  }

  const prismaMapped = tryMapPrismaError(error);
  if (prismaMapped) {
    const { logPrismaCode, ...payload } = prismaMapped;
    request.log.error(
      {
        err: error,
        prismaCode: logPrismaCode ?? error.code,
      },
      "Prisma client error",
    );

    return reply.code(payload.statusCode).send({
      success: false,
      message: payload.message,
      code: payload.code,
    });
  }

  return reply.code(500).send({
    success: false,

    message: "خطای داخلی سرور",

    code: "INTERNAL_ERROR",
  });
});
export default app;
