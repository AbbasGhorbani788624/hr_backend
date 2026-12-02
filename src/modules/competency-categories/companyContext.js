const resolveCompanyAdminContext = async (request, reply) => {
  const assignments = await request.server.prisma.userCompanyRole.findMany({
    where: {
      userId: request.auth.userId,
      companyId: { not: null },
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
    },
    select: {
      companyId: true,
    },
  });

  const companyIds = [...new Set(assignments.map(({ companyId }) => companyId))];

  if (companyIds.length === 0) {
    return reply.code(403).send({
      success: false,
      message: "شما مدیر هیچ شرکتی نیستید",
      code: "FORBIDDEN",
    });
  }

  if (companyIds.length > 1) {
    return reply.code(409).send({
      success: false,
      message: "برای این کاربر شرکت جاری مشخص نیست",
      code: "COMPANY_CONTEXT_AMBIGUOUS",
    });
  }

  request.auth.companyId = companyIds[0];
};

export default resolveCompanyAdminContext;
