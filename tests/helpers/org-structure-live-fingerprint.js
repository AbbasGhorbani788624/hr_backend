/**
 * Snapshot خلاصهٔ ساختار Live برای مقایسه قبل/بعد عملیات Draft (بدون اجرای mutate).
 */
export const captureLiveStructuralFingerprint = async (prisma, companyId) => {
  const [
    departments,
    positions,
    jobs,
    jobFamilies,
    jobLevels,
    orgLevels,
    sequences,
    positionJobRequirements,
    company,
  ] = await Promise.all([
    prisma.department.findMany({
      where: { companyId },
      select: { id: true, name: true, code: true, status: true, parentId: true },
      orderBy: { id: "asc" },
    }),
    prisma.position.findMany({
      where: { companyId },
      select: {
        id: true,
        title: true,
        positionCode: true,
        status: true,
        departmentId: true,
      },
      orderBy: { id: "asc" },
    }),
    prisma.job.findMany({
      where: { companyId },
      select: { id: true, title: true, code: true, status: true },
      orderBy: { id: "asc" },
    }),
    prisma.jobFamily.findMany({
      where: { companyId },
      select: { id: true, name: true, status: true },
      orderBy: { id: "asc" },
    }),
    prisma.jobLevel.findMany({
      where: { companyId },
      select: { id: true, name: true, rank: true },
      orderBy: { id: "asc" },
    }),
    prisma.departmentOrganizationalLevel.findMany({
      where: { companyId },
      select: { id: true, name: true, isActive: true },
      orderBy: { id: "asc" },
    }),
    prisma.companyCodeSequence.findMany({
      where: { companyId },
      select: { sequenceKey: true, lastNumber: true },
      orderBy: { sequenceKey: "asc" },
    }),
    prisma.positionJobRequirement.findMany({
      where: { companyId },
      select: {
        id: true,
        positionId: true,
        jobId: true,
        validFrom: true,
        validTo: true,
      },
      orderBy: [{ positionId: "asc" }, { jobId: "asc" }, { validFrom: "asc" }],
    }),
    prisma.company.findFirst({
      where: { id: companyId },
      select: {
        operationalOrgStructureVersionId: true,
        publishedOrgStructureVersionId: true,
      },
    }),
  ]);

  return {
    departments,
    positions,
    jobs,
    jobFamilies,
    jobLevels,
    orgLevels,
    sequences,
    positionJobRequirements,
    operationalOrgStructureVersionId: company?.operationalOrgStructureVersionId ?? null,
    publishedOrgStructureVersionId: company?.publishedOrgStructureVersionId ?? null,
  };
};

export const fingerprintsEqual = (left, right) =>
  JSON.stringify(left) === JSON.stringify(right);