import { assertOrganizationPermission } from "../modules/rbac/organization.authorization.js";

const requireOrganizationPermission = (permissionCode) => async (request, reply) => {
  const companyId = request.auth.companyId ?? request.params.companyId;

  if (!companyId) {
    return reply.code(400).send({
      success: false,
      message: "شناسه شرکت مشخص نیست",
      code: "COMPANY_ID_REQUIRED",
    });
  }

  try {
    await assertOrganizationPermission(
      request.server.prisma,
      request.auth.userId,
      companyId,
      permissionCode,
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

export default requireOrganizationPermission;