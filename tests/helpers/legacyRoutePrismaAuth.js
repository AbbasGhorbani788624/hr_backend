/**
 * Extends prisma mocks for legacy `/api/company/*` routes after Phase 7.2 permission middleware.
 */
export const patchLegacyRouteAuthPrisma = (
  prisma,
  { companyId, authorized = true } = {},
) => {
  const previousFindFirst = prisma.userCompanyRole?.findFirst?.bind(
    prisma.userCompanyRole,
  );

  prisma.userCompanyRole = {
    ...prisma.userCompanyRole,
    findMany: async ({ where } = {}) => {
      if (!authorized) {
        return [];
      }
      if (where?.role?.is?.code === "COMPANY_ADMIN") {
        return companyId ? [{ companyId }] : [];
      }
      if (where?.companyId?.not === null) {
        return companyId ? [{ companyId }] : [];
      }
      return [];
    },
    findFirst: async (args) => {
      if (typeof previousFindFirst === "function") {
        const result = await previousFindFirst(args);
        if (result) {
          return result;
        }
      }
      if (!authorized) {
        return null;
      }
      const where = args?.where ?? {};
      if (where.role?.is?.code === "COMPANY_ADMIN") {
        return { id: "company-admin-role" };
      }
      if (where.userId && where.companyId) {
        return { id: "company-role" };
      }
      return null;
    },
  };

  prisma.userPositionScope = {
    ...(prisma.userPositionScope ?? {}),
    findMany: async () => [],
    findFirst: async () => null,
  };

  if (!prisma.rolePermission) {
    prisma.rolePermission = {
      findFirst: async () => null,
    };
  }
};