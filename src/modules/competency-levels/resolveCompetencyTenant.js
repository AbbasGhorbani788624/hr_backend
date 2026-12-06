import { createError } from "../../errors/error.js";

/**
 * Resolves tenant company from competency id (legacy `/api/company/competencies/:id/*` paths).
 */
const resolveCompetencyTenant = async (request) => {
  const { id: competencyId } = request.params;

  const competency = await request.server.prisma.competency.findFirst({
    where: {
      id: competencyId,
      company: { is: { isActive: true } },
    },
    select: { companyId: true },
  });

  if (!competency) {
    throw createError("شایستگی پیدا نشد", 404, "COMPETENCY_NOT_FOUND");
  }

  request.auth.companyId = competency.companyId;
  request.competencyCompanyId = competency.companyId;
};

export default resolveCompetencyTenant;