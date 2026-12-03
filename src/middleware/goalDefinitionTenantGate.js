import { assertTenantCompanyGate } from "../modules/goal-definitions/goal-definition.authorization.js";

/**
 * Thin tenant gate for goal-definition routes: authenticated user must have
 * a company role or position scope in :companyId. Fine-grained RBAC runs in service.
 */
const requireGoalDefinitionTenantGate = async (request, reply) => {
  const companyId = request.params.companyId;

  if (!companyId) {
    return reply.code(400).send({
      success: false,
      message: "شناسه شرکت مشخص نشده است",
      code: "COMPANY_ID_REQUIRED",
    });
  }

  try {
    await assertTenantCompanyGate(
      request.server.prisma,
      request.auth.userId,
      companyId,
    );
  } catch (error) {
    if (error.statusCode) {
      return reply.code(error.statusCode).send({
        success: false,
        message: error.message,
        code: error.code,
      });
    }
    throw error;
  }
};

export default requireGoalDefinitionTenantGate;