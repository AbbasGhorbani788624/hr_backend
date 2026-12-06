/** @deprecated Use `resolveCompetencyTenant.js` + organization permissions (Phase 9). */
import { createError } from "../../errors/error.js";

const resolveCompetencyCompany = async (request) => {
  const { userId } = request.auth;
  const { id: competencyId } = request.params;

  const competency = await request.server.prisma.competency.findFirst({
    where: {
      id: competencyId,
      company: {
        is: {
          isActive: true,
          userCompanyRoles: {
            some: {
              userId,
              role: {
                is: {
                  companyId: null,
                  code: "COMPANY_ADMIN",
                },
              },
            },
          },
        },
      },
    },
    select: {
      companyId: true,
    },
  });

  if (!competency) {
    throw createError("شایستگی پیدا نشد", 404, "COMPETENCY_NOT_FOUND");
  }

  request.competencyCompanyId = competency.companyId;
};

export default resolveCompetencyCompany;
