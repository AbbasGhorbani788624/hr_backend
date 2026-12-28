import { createError } from "../../errors/error.js";
import { assertOrgStructureVersionRead } from "./org-structure-version.authorization.js";
import { compareAllPositionFacets } from "./org-structure-facet-snapshot.util.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import {
  compareEntityCollections,
  compareLinkCollections,
} from "./org-structure-version-compare.util.js";
import { getOrgStructureVersionContent } from "./org-structure-version.service.js";
import { enrichSnapshotContentPositionJobLinks } from "./derive-snapshot-position-job-links.js";

const deptLabel = (row, parentById) => {
  if (!row) {
    return "—";
  }
  const parent =
    row.parentEntityId && parentById?.get(row.parentEntityId)
      ? parentById.get(row.parentEntityId).name
      : null;
  return parent ? `${row.name} (زیرمجموعهٔ ${parent})` : row.name;
};

const positionLabel = (row) =>
  row ? `${row.title}${row.departmentName ? ` — ${row.departmentName}` : ""}` : "—";

const jobLabel = (row) => (row ? row.title : "—");

const compareOrgLevels = (leftRows, rightRows) =>
  compareEntityCollections(leftRows, rightRows, {
    labelFn: (row) => row.name ?? "—",
    numericFields: new Set(["rank"]),
    scalarFields: [
      ["name", "نام"],
      ["code", "کد"],
      ["rank", "رتبه"],
      ["isActive", "فعال"],
      ["description", "توضیحات"],
    ],
  });

const positionTitleById = (positions) =>
  new Map((positions ?? []).map((row) => [row.entityId, row.title]));

const compareDepartments = (
  leftRows,
  rightRows,
  leftPositions,
  rightPositions,
) => {
  const parentMaps = {
    left: new Map(leftRows.map((row) => [row.entityId, row])),
    right: new Map(rightRows.map((row) => [row.entityId, row])),
  };
  const leftPosTitles = positionTitleById(leftPositions);
  const rightPosTitles = positionTitleById(rightPositions);

  return compareEntityCollections(leftRows, rightRows, {
    labelFn: (row, phase) =>
      deptLabel(
        row,
        phase === "removed" ? parentMaps.left : parentMaps.right,
      ),
    scalarFields: [
      ["name", "نام"],
      ["code", "کد"],
      ["description", "توضیحات"],
      ["mission", "ماموریت"],
      ["process", "فرایند"],
      ["supplementaryDescription", "توضیحات تکمیلی"],
      ["status", "وضعیت"],
      ["unitRole", "نقش واحد"],
      ["isSalesUnit", "واحد فروش"],
    ],
    extraDiff: (leftRow, rightRow, label) => {
      const extra = [];
      if ((leftRow.parentEntityId ?? null) !== (rightRow.parentEntityId ?? null)) {
        extra.push({
          field: "parentEntityId",
          fieldLabel: "واحد والد",
          before: deptLabel(
            leftRow.parentEntityId
              ? parentMaps.left.get(leftRow.parentEntityId)
              : null,
            parentMaps.left,
          ),
          after: deptLabel(
            rightRow.parentEntityId
              ? parentMaps.right.get(rightRow.parentEntityId)
              : null,
            parentMaps.right,
          ),
          entityLabel: label,
        });
      }
      if (
        (leftRow.organizationalLevelEntityId ?? null) !==
        (rightRow.organizationalLevelEntityId ?? null)
      ) {
        extra.push({
          field: "organizationalLevelEntityId",
          fieldLabel: "رده سازمانی",
          before: leftRow.orgLevelName ?? "—",
          after: rightRow.orgLevelName ?? "—",
          entityLabel: label,
        });
      }
      if (
        (leftRow.managerPositionEntityId ?? null) !==
        (rightRow.managerPositionEntityId ?? null)
      ) {
        extra.push({
          field: "managerPositionEntityId",
          fieldLabel: "پست مدیریتی",
          before: leftRow.managerPositionEntityId
            ? leftPosTitles.get(leftRow.managerPositionEntityId) ?? "پست"
            : "—",
          after: rightRow.managerPositionEntityId
            ? rightPosTitles.get(rightRow.managerPositionEntityId) ?? "پست"
            : "—",
          entityLabel: label,
        });
      }
      return extra;
    },
  });
};

const comparePositions = (leftRows, rightRows) =>
  compareEntityCollections(leftRows, rightRows, {
    labelFn: (row) => positionLabel(row),
    numericFields: new Set(["capacity"]),
    scalarFields: [
      ["title", "عنوان"],
      ["positionCode", "کد پست"],
      ["purpose", "هدف"],
      ["description", "توضیحات"],
      ["positionType", "نوع پست"],
      ["managementLevel", "سطح مدیریت"],
      ["capacity", "ظرفیت"],
      ["isManagerial", "مدیریتی"],
      ["status", "وضعیت"],
    ],
    extraDiff: (leftRow, rightRow, label) => {
      if ((leftRow.departmentEntityId ?? null) === (rightRow.departmentEntityId ?? null)) {
        return [];
      }
      return [
        {
          field: "departmentEntityId",
          fieldLabel: "واحد سازمانی",
          before: leftRow.departmentName ?? "—",
          after: rightRow.departmentName ?? "—",
          entityLabel: label,
        },
      ];
    },
  });

const compareRelations = (leftRows, rightRows, leftPositions, rightPositions) => {
  const leftPos = new Map(leftPositions.map((row) => [row.entityId, row]));
  const rightPos = new Map(rightPositions.map((row) => [row.entityId, row]));

  const relLabel = (row, posMap) => {
    const parent = posMap.get(row.parentPositionEntityId);
    const child = posMap.get(row.childPositionEntityId);
    const fallbackParent = row.parentPositionTitle;
    const fallbackChild = row.childPositionTitle;
    return `${parent?.title ?? fallbackParent ?? "؟"} ← ${child?.title ?? fallbackChild ?? "؟"}`;
  };

  return compareEntityCollections(leftRows, rightRows, {
    labelFn: (row) => relLabel(row, rightPos),
    scalarFields: [
      ["relationType", "نوع رابطه"],
      ["isPrimary", "اصلی"],
      ["status", "وضعیت"],
      ["startDate", "تاریخ شروع"],
      ["endDate", "تاریخ پایان"],
    ],
    extraDiff: (leftRow, rightRow, label) => {
      const extra = [];
      if (
        (leftRow.parentPositionEntityId ?? null) !== (rightRow.parentPositionEntityId ?? null)
      ) {
        extra.push({
          field: "parentPositionEntityId",
          fieldLabel: "پست والد",
          before: relLabel(leftRow, leftPos).split(" ← ")[0],
          after: relLabel(rightRow, rightPos).split(" ← ")[0],
          entityLabel: label,
        });
      }
      if (
        (leftRow.childPositionEntityId ?? null) !== (rightRow.childPositionEntityId ?? null)
      ) {
        extra.push({
          field: "childPositionEntityId",
          fieldLabel: "پست فرزند",
          before: relLabel(leftRow, leftPos).split(" ← ")[1] ?? "؟",
          after: relLabel(rightRow, rightPos).split(" ← ")[1] ?? "؟",
          entityLabel: label,
        });
      }
      return extra;
    },
  });
};

const compareJobFamilies = (leftRows, rightRows) => {
  const left = new Map(leftRows.map((row) => [row.entityId, row]));
  const right = new Map(rightRows.map((row) => [row.entityId, row]));

  return compareEntityCollections(leftRows, rightRows, {
    labelFn: (row) => row.name,
    scalarFields: [
      ["name", "نام"],
      ["code", "کد"],
      ["description", "توضیحات"],
      ["status", "وضعیت"],
    ],
    extraDiff: (leftRow, rightRow, label) => {
      if ((leftRow.parentEntityId ?? null) === (rightRow.parentEntityId ?? null)) {
        return [];
      }
      const beforeParent = leftRow.parentEntityId
        ? left.get(leftRow.parentEntityId)?.name ??
          right.get(leftRow.parentEntityId)?.name ??
          "والد"
        : "—";
      const afterParent = rightRow.parentEntityId
        ? right.get(rightRow.parentEntityId)?.name ??
          left.get(rightRow.parentEntityId)?.name ??
          "والد"
        : "—";
      return [
        {
          field: "parentEntityId",
          fieldLabel: "دسته والد",
          before: beforeParent,
          after: afterParent,
          entityLabel: label,
        },
      ];
    },
  });
};

const compareJobLevels = (leftRows, rightRows) =>
  compareEntityCollections(leftRows, rightRows, {
    labelFn: (row) => row.name,
    numericFields: new Set(["rank"]),
    scalarFields: [
      ["name", "نام"],
      ["code", "کد"],
      ["rank", "رتبه"],
      ["description", "توضیحات"],
    ],
  });

const compareJobsWithContext = (
  leftRows,
  rightRows,
  leftJobFamilies,
  rightJobFamilies,
  leftJobLevels,
  rightJobLevels,
) => {
  const leftFamilies = new Map(leftJobFamilies.map((r) => [r.entityId, r]));
  const rightFamilies = new Map(rightJobFamilies.map((r) => [r.entityId, r]));
  const leftLevels = new Map(leftJobLevels.map((r) => [r.entityId, r]));
  const rightLevels = new Map(rightJobLevels.map((r) => [r.entityId, r]));
  const leftJobById = new Map(leftRows.map((r) => [r.entityId, r]));
  const rightJobById = new Map(rightRows.map((r) => [r.entityId, r]));

  const familyName = (row, side) => {
    if (row.jobFamilyName) {
      return row.jobFamilyName;
    }
  const id = row.jobFamilyEntityId;
    if (!id) {
      return "—";
    }
    return (
      (side === "left" ? leftFamilies : rightFamilies).get(id)?.name ?? "دسته"
    );
  };
  const levelName = (row, side) => {
    if (row.jobLevelName) {
      return row.jobLevelName;
    }
    const id = row.jobLevelEntityId;
    if (!id) {
      return "—";
    }
    return (side === "left" ? leftLevels : rightLevels).get(id)?.name ?? "سطح";
  };

  return compareEntityCollections(leftRows, rightRows, {
    labelFn: (row) => jobLabel(row),
    scalarFields: [
      ["title", "عنوان"],
      ["code", "کد شغل"],
      ["purpose", "هدف"],
      ["supplementaryDescription", "توضیحات تکمیلی"],
      ["qualificationConditions", "شرایط احراز"],
      ["status", "وضعیت"],
    ],
    extraDiff: (leftRow, rightRow, label) => {
      const extra = [];
      if (
        (leftRow.jobFamilyEntityId ?? null) !== (rightRow.jobFamilyEntityId ?? null)
      ) {
        extra.push({
          field: "jobFamilyEntityId",
          fieldLabel: "دسته شغلی",
          before: familyName(leftRow, "left"),
          after: familyName(rightRow, "right"),
          entityLabel: label,
        });
      }
      if (
        (leftRow.jobLevelEntityId ?? null) !== (rightRow.jobLevelEntityId ?? null)
      ) {
        extra.push({
          field: "jobLevelEntityId",
          fieldLabel: "سطح شغلی",
          before: levelName(leftRow, "left"),
          after: levelName(rightRow, "right"),
          entityLabel: label,
        });
      }
      if ((leftRow.parentJobEntityId ?? null) !== (rightRow.parentJobEntityId ?? null)) {
        const parentTitle = (id, side) => {
          if (!id) {
            return "—";
          }
          const fromSide =
            side === "left"
              ? leftJobById.get(id)?.title
              : rightJobById.get(id)?.title;
          return (
            fromSide ??
            leftJobById.get(id)?.title ??
            rightJobById.get(id)?.title ??
            "شغل والد"
          );
        };
        extra.push({
          field: "parentJobEntityId",
          fieldLabel: "شغل والد",
          before: parentTitle(leftRow.parentJobEntityId, "left"),
          after: parentTitle(rightRow.parentJobEntityId, "right"),
          entityLabel: label,
        });
      }
      return extra;
    },
  });
};

const positionJobLinkIntervalKeyPart = (value) =>
  value == null || value === "" ? "" : toDateOnly(value);

/** یک بازهٔ اعتبار per ردیف — چند بازه برای همان پست/شغل در Snapshot مجاز است. */
const positionJobLinkKey = (row) =>
  [
    row.positionEntityId,
    row.jobEntityId,
    positionJobLinkIntervalKeyPart(row.validFrom),
    positionJobLinkIntervalKeyPart(row.validTo),
  ].join("\0");

const positionJobLinkLabel = (row) => {
  const to = row.validTo ? toDateOnly(row.validTo) : "باز";
  const from = row.validFrom ? toDateOnly(row.validFrom) : "—";
  return `${row.positionTitle} ↔ ${row.jobTitle} (${from} – ${to})`;
};

const assignmentRowKey = (row) =>
  [
    row.employeeId,
    row.positionEntityId ?? row.jobEntityId,
    row.startDate,
    row.endDate ?? "",
    row.status,
    row.isPrimary ? "1" : "0",
  ].join("\0");

const compareEmployeePositionAssignments = (leftRows, rightRows) =>
  compareLinkCollections(leftRows ?? [], rightRows ?? [], {
    linkKeyFn: assignmentRowKey,
    labelFn: (row) =>
      `${row.employeeDisplayName ?? row.employeeId} → ${row.positionEntityId}`,
    scalarFields: [
      ["status", "وضعیت"],
      ["startDate", "شروع"],
      ["endDate", "پایان"],
      ["isPrimary", "اصلی"],
      ["workDepartmentEntityId", "واحد کاری"],
    ],
  });

const compareEmployeeJobAssignments = (leftRows, rightRows) =>
  compareLinkCollections(leftRows ?? [], rightRows ?? [], {
    linkKeyFn: (row) =>
      [row.employeeId, row.jobEntityId, row.startDate, row.endDate ?? "", row.status, row.isPrimary ? "1" : "0"].join(
        "\0",
      ),
    labelFn: (row) => `${row.employeeDisplayName ?? row.employeeId} → ${row.jobEntityId}`,
    scalarFields: [
      ["status", "وضعیت"],
      ["startDate", "شروع"],
      ["endDate", "پایان"],
      ["isPrimary", "اصلی"],
    ],
  });

const comparePositionJobLinks = (leftRows, rightRows) =>
  compareLinkCollections(leftRows, rightRows, {
    linkKeyFn: positionJobLinkKey,
    labelFn: positionJobLinkLabel,
    numericFields: new Set(["employeeCountAtCapture"]),
    scalarFields: [
      ["validFrom", "اعتبار از"],
      ["validTo", "اعتبار تا"],
      ["employeeCountAtCapture", "تعداد کارمند در ثبت"],
    ],
  });

export const compareOrgStructureVersions = async (
  prisma,
  { companyId, actorUserId, leftVersionId, rightVersionId },
) => {
  await assertOrgStructureVersionRead(prisma, actorUserId, companyId);

  const [leftMeta, rightMeta] = await Promise.all([
    prisma.orgStructureVersion.findFirst({
      where: { id: leftVersionId, companyId },
      select: { id: true, versionNumber: true, title: true, status: true },
    }),
    prisma.orgStructureVersion.findFirst({
      where: { id: rightVersionId, companyId },
      select: { id: true, versionNumber: true, title: true, status: true },
    }),
  ]);

  if (!leftMeta || !rightMeta) {
    throw createError("یکی از نسخه‌ها پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }

  const [leftContent, rightContent] = await Promise.all([
    getOrgStructureVersionContent(prisma, {
      companyId,
      versionId: leftVersionId,
      actorUserId,
    }),
    getOrgStructureVersionContent(prisma, {
      companyId,
      versionId: rightVersionId,
      actorUserId,
    }),
  ]);

  const orgLevels = compareOrgLevels(leftContent.orgLevels, rightContent.orgLevels);
  const departments = compareDepartments(
    leftContent.departments,
    rightContent.departments,
    leftContent.positions,
    rightContent.positions,
  );
  const positions = comparePositions(leftContent.positions, rightContent.positions);
  const positionRelations = compareRelations(
    leftContent.positionRelations,
    rightContent.positionRelations,
    leftContent.positions,
    rightContent.positions,
  );
  const jobFamilies = compareJobFamilies(
    leftContent.jobFamilies,
    rightContent.jobFamilies,
  );
  const jobLevels = compareJobLevels(leftContent.jobLevels, rightContent.jobLevels);
  const jobs = compareJobsWithContext(
    leftContent.jobs,
    rightContent.jobs,
    leftContent.jobFamilies,
    rightContent.jobFamilies,
    leftContent.jobLevels,
    rightContent.jobLevels,
  );
  const leftEnriched = enrichSnapshotContentPositionJobLinks(leftContent, {
    asOfDate: leftContent.captureAsOfDate,
  });
  const rightEnriched = enrichSnapshotContentPositionJobLinks(rightContent, {
    asOfDate: rightContent.captureAsOfDate,
  });
  const positionJobLinks = comparePositionJobLinks(
    leftEnriched.positionJobLinks,
    rightEnriched.positionJobLinks,
  );
  const employeePositionAssignments = compareEmployeePositionAssignments(
    leftContent.employeePositionAssignments,
    rightContent.employeePositionAssignments,
  );
  const employeeJobAssignments = compareEmployeeJobAssignments(
    leftContent.employeeJobAssignments,
    rightContent.employeeJobAssignments,
  );
  const positionFacets = compareAllPositionFacets(
    leftContent.positions,
    rightContent.positions,
  );

  const userLeftIsOlder = leftMeta.versionNumber <= rightMeta.versionNumber;

  return {
    leftVersion: leftMeta,
    rightVersion: rightMeta,
    compareOrientation: {
      olderVersionNumber: Math.min(leftMeta.versionNumber, rightMeta.versionNumber),
      newerVersionNumber: Math.max(leftMeta.versionNumber, rightMeta.versionNumber),
      userLeftIsOlder,
    },
    orgLevels,
    departments,
    positions,
    positionRelations,
    jobFamilies,
    jobLevels,
    jobs,
    positionJobLinks,
    employeePositionAssignments,
    employeeJobAssignments,
    derivedPositionJobLinksNote:
      (leftContent.employeePositionAssignments?.length ?? 0) > 0 ||
      (rightContent.employeePositionAssignments?.length ?? 0) > 0
        ? "مقایسه پیوند پست–شغل از انتساب‌های Snapshot مشتق شده است."
        : null,
    positionFacets,
  };
};