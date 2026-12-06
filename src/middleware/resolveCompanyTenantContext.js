/**
 * Resolves request.auth.companyId for legacy `/api/company/*` routes.
 * COMPANY_ADMIN (single company) or exactly one active company via role or position scope.
 */
const readRequestedCompanyId = (request) => {
  const header = request.headers["x-company-id"];
  if (typeof header === "string" && header.trim()) {
    return header.trim();
  }
  return null;
};

const resolveCompanyTenantContext = async (request, reply) => {
  const userId = request.auth.userId;
  const prisma = request.server.prisma;
  const requestedCompanyId = readRequestedCompanyId(request);

  const adminAssignments = await prisma.userCompanyRole.findMany({
    where: {
      userId,
      companyId: { not: null },
      company: { is: { isActive: true } },
      role: {
        is: {
          companyId: null,
          code: "COMPANY_ADMIN",
        },
      },
    },
    select: { companyId: true },
  });

  const adminCompanyIds = [...new Set(adminAssignments.map((row) => row.companyId))];
  if (
    requestedCompanyId &&
    adminCompanyIds.includes(requestedCompanyId)
  ) {
    request.auth.companyId = requestedCompanyId;
    return;
  }
  if (adminCompanyIds.length === 1) {
    request.auth.companyId = adminCompanyIds[0];
    return;
  }
  if (adminCompanyIds.length > 1) {
    return reply.code(409).send({
      success: false,
      message: "برای این کاربر شرکت جاری مشخص نیست",
      code: "COMPANY_CONTEXT_AMBIGUOUS",
    });
  }

  const roleAssignments = await prisma.userCompanyRole.findMany({
    where: {
      userId,
      companyId: { not: null },
      company: { is: { isActive: true } },
    },
    select: { companyId: true },
  });

  const scopeAssignments = await prisma.userPositionScope.findMany({
    where: {
      userId,
      company: { is: { isActive: true } },
    },
    select: { companyId: true },
  });

  const tenantIds = [
    ...new Set([
      ...roleAssignments.map((row) => row.companyId),
      ...scopeAssignments.map((row) => row.companyId),
    ]),
  ];

  if (tenantIds.length === 0) {
    return reply.code(403).send({
      success: false,
      message: "دسترسی به شرکت مجاز نیست",
      code: "FORBIDDEN",
    });
  }

  if (requestedCompanyId && tenantIds.includes(requestedCompanyId)) {
    request.auth.companyId = requestedCompanyId;
    return;
  }

  if (tenantIds.length > 1) {
    return reply.code(409).send({
      success: false,
      message: "برای این کاربر شرکت جاری مشخص نیست",
      code: "COMPANY_CONTEXT_AMBIGUOUS",
    });
  }

  request.auth.companyId = tenantIds[0];
};

export default resolveCompanyTenantContext;