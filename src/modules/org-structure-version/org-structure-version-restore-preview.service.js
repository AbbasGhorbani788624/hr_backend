import { createError } from "../../errors/error.js";
import { assertOrgStructureVersionRead } from "./org-structure-version.authorization.js";
import { getOrgStructureVersionContent } from "./org-structure-version.service.js";

const personName = (person) =>
  [person?.firstName, person?.lastName].filter(Boolean).join(" ").trim() || "کارمند";

export const getOrgStructureVersionRestorePreview = async (
  prisma,
  { companyId, versionId, actorUserId },
) => {
  await assertOrgStructureVersionRead(prisma, actorUserId, companyId);

  const version = await prisma.orgStructureVersion.findFirst({
    where: { id: versionId, companyId },
    select: {
      id: true,
      versionNumber: true,
      title: true,
      status: true,
      captureAsOfDate: true,
    },
  });
  if (!version) {
    throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }

  const content = await getOrgStructureVersionContent(prisma, {
    companyId,
    versionId,
    actorUserId,
  });

  const positionByEntityId = new Map(
    content.positions.map((row) => [row.entityId, row]),
  );
  const jobByEntityId = new Map(content.jobs.map((row) => [row.entityId, row]));

  const activePositionIds = new Set(
    content.positions
      .filter((row) => row.status === "ACTIVE")
      .map((row) => row.entityId),
  );
  const activeJobIds = new Set(
    content.jobs.filter((row) => row.status === "ACTIVE").map((row) => row.entityId),
  );

  const [positionAssignments, jobAssignments] = await Promise.all([
    prisma.employeePositionAssignment.findMany({
      where: {
        companyId,
        status: "ACTIVE",
        deletedAt: null,
        isPrimary: true,
      },
      select: {
        id: true,
        positionId: true,
        employee: {
          select: {
            employeeCode: true,
            person: { select: { firstName: true, lastName: true } },
          },
        },
        position: { select: { title: true, status: true } },
      },
    }),
    prisma.employeeJobAssignment.findMany({
      where: {
        companyId,
        status: "ACTIVE",
        isPrimary: true,
      },
      select: {
        id: true,
        jobId: true,
        employee: {
          select: {
            employeeCode: true,
            person: { select: { firstName: true, lastName: true } },
          },
        },
        job: { select: { title: true, status: true } },
      },
    }),
  ]);

  const conflicts = [];

  for (const row of positionAssignments) {
    const snap = positionByEntityId.get(row.positionId);
    const employeeLabel = personName(row.employee.person);
    const code = row.employee.employeeCode
      ? ` (${row.employee.employeeCode})`
      : "";

    if (!snap) {
      conflicts.push({
        kind: "POSITION_NOT_IN_SNAPSHOT",
        severity: "warning",
        employeeName: employeeLabel + code,
        positionTitle: row.position.title,
        message: `${employeeLabel} هم‌اکنون به پست «${row.position.title}» انتساب فعال دارد؛ این پست در Snapshot نسخهٔ انتخاب‌شده وجود ندارد.`,
      });
      continue;
    }
    if (snap.status === "INACTIVE") {
      conflicts.push({
        kind: "POSITION_INACTIVE_IN_SNAPSHOT",
        severity: "warning",
        employeeName: employeeLabel + code,
        positionTitle: snap.title,
        message: `${employeeLabel} به پست «${row.position.title}» انتساب دارد؛ در Snapshot این پست غیرفعال است.`,
      });
    } else if (!activePositionIds.has(row.positionId)) {
      conflicts.push({
        kind: "POSITION_NOT_ACTIVE_IN_SNAPSHOT",
        severity: "warning",
        employeeName: employeeLabel + code,
        positionTitle: snap.title,
        message: `پست «${snap.title}» در Snapshot فعال نیست اما انتساب کارمند فعال است.`,
      });
    }
  }

  for (const row of jobAssignments) {
    const snap = jobByEntityId.get(row.jobId);
    const employeeLabel = personName(row.employee.person);
    const code = row.employee.employeeCode
      ? ` (${row.employee.employeeCode})`
      : "";

    if (!snap) {
      conflicts.push({
        kind: "JOB_NOT_IN_SNAPSHOT",
        severity: "warning",
        employeeName: employeeLabel + code,
        jobTitle: row.job.title,
        message: `${employeeLabel} هم‌اکنون شغل فعال «${row.job.title}» دارد؛ این شغل در Snapshot نسخهٔ انتخاب‌شده نیست.`,
      });
      continue;
    }
    if (snap.status === "INACTIVE") {
      conflicts.push({
        kind: "JOB_INACTIVE_IN_SNAPSHOT",
        severity: "warning",
        employeeName: employeeLabel + code,
        jobTitle: snap.title,
        message: `${employeeLabel} شغل فعال «${row.job.title}» دارد؛ در Snapshot این شغل غیرفعال است.`,
      });
    } else if (!activeJobIds.has(row.jobId)) {
      conflicts.push({
        kind: "JOB_NOT_ACTIVE_IN_SNAPSHOT",
        severity: "warning",
        employeeName: employeeLabel + code,
        jobTitle: snap.title,
        message: `شغل «${snap.title}» در Snapshot فعال نیست اما انتساب شغلی فعال وجود دارد.`,
      });
    }
  }

  return {
    baseVersion: {
      id: version.id,
      versionNumber: version.versionNumber,
      title: version.title,
      status: version.status,
    },
    snapshotSummary: {
      departmentCount: content.departments.length,
      positionCount: content.positions.length,
      jobCount: content.jobs.length,
      activePrimaryPositionAssignments: positionAssignments.length,
      activePrimaryJobAssignments: jobAssignments.length,
    },
    conflicts,
    hasConflicts: conflicts.length > 0,
    note:
      "بازیابی فقط یک نسخهٔ ساختاری جدید (پیشنهادی) می‌سازد. ساختار جاری، انتساب‌های کارکنان و ارزیابی‌ها بدون تغییر می‌مانند تا پس از تصویب و انتشار.",
  };
};