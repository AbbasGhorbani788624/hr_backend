import { isIntervalValidOnDate } from "../shared/date-interval.js";

export const findPositionJobRequirementOnDate = async (
  tx,
  { companyId, positionId, jobId, asOfDate },
) => {
  const rows = await tx.positionJobRequirement.findMany({
    where: { companyId, positionId, jobId },
    select: {
      id: true,
      validFrom: true,
      validTo: true,
      isPrimary: true,
    },
    orderBy: { validFrom: "desc" },
  });

  return rows.find((row) => isIntervalValidOnDate(row, asOfDate)) ?? null;
};