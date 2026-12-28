/**
 * تعارض کد Snapshot با رکورد Live دیگر (شناسه متفاوت) — بدون بازنویسی کد در activate.
 */
export const collectSnapshotLiveBusinessCodeConflicts = async (
  prisma,
  companyId,
  content,
) => {
  const items = [];

  const departmentCodes = [
    ...new Set(
      content.departments
        .map((row) => row.code)
        .filter((code) => code != null && String(code).trim() !== ""),
    ),
  ];

  if (departmentCodes.length > 0) {
    const liveRows = await prisma.department.findMany({
      where: { companyId, code: { in: departmentCodes } },
      select: { id: true, code: true, name: true },
    });
    const snapByCode = new Map(
      content.departments
        .filter((row) => row.code)
        .map((row) => [row.code, row]),
    );
    for (const live of liveRows) {
      const snap = snapByCode.get(live.code);
      if (snap && snap.entityId !== live.id) {
        items.push({
          kind: "SNAPSHOT_DEPARTMENT_CODE_CONFLICTS_WITH_LIVE",
          severity: "critical",
          code: live.code,
          snapshotEntityId: snap.entityId,
          liveEntityId: live.id,
          departmentName: snap.name ?? live.name,
          message: `کد واحد «${live.code}» در Snapshot به شناسهٔ ${snap.entityId} است اما در ساختار عملیاتی واحد «${live.name}» با شناسهٔ ${live.id} همان کد را دارد.`,
        });
      }
    }
  }

  const positionCodes = [
    ...new Set(
      content.positions
        .map((row) => row.positionCode)
        .filter((code) => code != null && String(code).trim() !== ""),
    ),
  ];

  if (positionCodes.length > 0) {
    const liveRows = await prisma.position.findMany({
      where: { companyId, positionCode: { in: positionCodes } },
      select: { id: true, positionCode: true, title: true },
    });
    const snapByCode = new Map(
      content.positions.map((row) => [row.positionCode, row]),
    );
    for (const live of liveRows) {
      const snap = snapByCode.get(live.positionCode);
      if (snap && snap.entityId !== live.id) {
        items.push({
          kind: "SNAPSHOT_POSITION_CODE_CONFLICTS_WITH_LIVE",
          severity: "critical",
          positionCode: live.positionCode,
          snapshotEntityId: snap.entityId,
          liveEntityId: live.id,
          positionTitle: snap.title ?? live.title,
          message: `کد پست «${live.positionCode}» در Snapshot به شناسهٔ ${snap.entityId} است اما پست عملیاتی «${live.title}» با شناسهٔ ${live.id} همان کد را دارد.`,
        });
      }
    }
  }

  const jobCodes = [
    ...new Set(
      content.jobs
        .map((row) => row.code)
        .filter((code) => code != null && String(code).trim() !== ""),
    ),
  ];

  if (jobCodes.length > 0) {
    const liveRows = await prisma.job.findMany({
      where: { companyId, code: { in: jobCodes } },
      select: { id: true, code: true, title: true },
    });
    const snapByCode = new Map(content.jobs.filter((row) => row.code).map((row) => [row.code, row]));
    for (const live of liveRows) {
      const snap = snapByCode.get(live.code);
      if (snap && snap.entityId !== live.id) {
        items.push({
          kind: "SNAPSHOT_JOB_CODE_CONFLICTS_WITH_LIVE",
          severity: "critical",
          code: live.code,
          snapshotEntityId: snap.entityId,
          liveEntityId: live.id,
          jobTitle: snap.title ?? live.title,
          message: `کد شغل «${live.code}» در Snapshot به شناسهٔ ${snap.entityId} است اما شغل عملیاتی «${live.title}» با شناسهٔ ${live.id} همان کد را دارد.`,
        });
      }
    }
  }

  return items;
};