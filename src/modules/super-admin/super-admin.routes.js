import companyRoutes from "./companies/company.routes.js";
import companyUserRoutes from "./users/company-users.routes.js";
import globalUserRoutes from "./users/global-users.routes.js";
import dashboardRoutes from "./dashboard/dashboard.routes.js";
import auditLogRoutes from "./audit-logs/audit-log.routes.js";
import accountSecurityRoutes from "./security/account-security.routes.js";

export default async function superAdminRoutes(fastify) {
  await fastify.register(companyRoutes, { prefix: "/api/admin/companies" });
  await fastify.register(companyUserRoutes, {
    prefix: "/api/admin/companies",
  });
  await fastify.register(globalUserRoutes, { prefix: "/api/admin/users" });
  await fastify.register(auditLogRoutes, { prefix: "/api/admin/audit-logs" });
  await fastify.register(accountSecurityRoutes, {
    prefix: "/api/admin/security",
  });
  await fastify.register(dashboardRoutes, { prefix: "/api/super-admin" });
}
