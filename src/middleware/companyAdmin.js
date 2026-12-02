import { createError } from "../errors/error.js";

const companyAdminWhere = (userId, companyId) => ({
  userId,
  companyId,
  company: {
    is: {
      isActive: true,
    },
  },
  role: {
    is: {
      companyId: null,
      code: "COMPANY_ADMIN",
    },
  },
});

const requireCompanyAdmin = async (request, reply) => {
  const companyId = request.competencyCompanyId ?? request.params.companyId;

  if (!companyId) {
    throw createError("شناسه شرکت مشخص نشده است", 400, "COMPANY_ID_REQUIRED");
  }

  const assignment = await request.server.prisma.userCompanyRole.findFirst({
    where: companyAdminWhere(request.auth.userId, companyId),
    select: {
      id: true,
    },
  });

  if (!assignment) {
    return reply.code(403).send({
      success: false,
      message: "شما مدیر این شرکت نیستید",
      code: "FORBIDDEN",
    });
  }
};

export const assertCompanyAdmin = async (tx, userId, companyId) => {
  const assignment = await tx.userCompanyRole.findFirst({
    where: companyAdminWhere(userId, companyId),
    select: {
      id: true,
    },
  });

  if (!assignment) {
    throw createError("شما مدیر این شرکت نیستید", 403, "FORBIDDEN");
  }
};

export default requireCompanyAdmin;
