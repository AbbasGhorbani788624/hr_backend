/**
 * PERSON / PERFORMANCE profile section (no job/position assignment).
 */
export const ensurePersonPerformanceSection = async (
  tx,
  { companyId, employeeId },
) => {
  const profile = await tx.employeeProfile.upsert({
    where: { employeeId },
    update: {},
    create: {
      companyId,
      employeeId,
    },
  });

  let section = await tx.profileSection.findFirst({
    where: {
      profileId: profile.id,
      companyId,
      employeeId,
      subject: "PERSON",
      kind: "PERFORMANCE",
      jobAssignmentId: null,
      positionAssignmentId: null,
    },
  });

  if (!section) {
    section = await tx.profileSection.create({
      data: {
        profileId: profile.id,
        companyId,
        employeeId,
        subject: "PERSON",
        kind: "PERFORMANCE",
        jobAssignmentId: null,
        positionAssignmentId: null,
        description: null,
      },
    });
  }

  return section;
};