import { assertTenantCompanyGate } from "../modules/evaluations/evaluation.authorization.js";

/**
 * Tenant gate for evaluation routes: user must have company role or position scope.
 * Fine-grained evaluation permissions run in service/authorization.
 */
const requireEvaluationTenantGate = async (request, reply) => {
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

export default requireEvaluationTenantGate;