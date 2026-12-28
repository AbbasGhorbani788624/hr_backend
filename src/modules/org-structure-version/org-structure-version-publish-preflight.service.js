import { createError } from "../../errors/error.js";
import { calendarTodayIso, parseDate } from "../../utils/dates.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { listDerivedPositionJobLinks } from "../org-structure/position-job-derived-links.service.js";
import { assertOrgStructureVersionRead } from "./org-structure-version.authorization.js";
import {
  collectSnapshotFacetPreflightIssues,
  loadLiveFacetsByPositionId,
} from "./org-structure-facet-snapshot.util.js";
import {
  detectOperationalManagerialCycle,
  isRelationActiveOnDate,
} from "../positions/position-relation-interval.js";
import { loadOrgStructureVersionSnapshotContent } from "./org-structure-version.service.js";
import { isOrgStructureSnapshotOwnedPositionRelation } from "./org-structure-position-relation-snapshot.util.js";
import { collectSnapshotLiveBusinessCodeConflicts } from "./org-structure-version-snapshot-live-code-conflicts.service.js";
import {
  collectSnapshotPositionJobLinkCriticalIssues,
  snapshotPositionJobLinkIntervalKey,
} from "./org-structure-version-snapshot-position-job-links.validation.js";
import { isIntervalValidOnDate } from "../shared/date-interval.js";
import { collectSnapshotJobStructuralCriticalIssues } from "./org-structure-version-draft-job.validation.js";
import {
  PREFLIGHT_PHASE,
  buildPreflightDatePolicyNotes,
  resolveVersionPreflightStructuralDate,
} from "./org-structure-version-preflight-effective-dates.js";
import { assertDecreeValidFromNotFuture } from "./org-structure-version-decree-valid-from.js";
import { detectDepartmentCycle } from "./org-structure-version-hierarchy-cycle.util.js";
import {
  derivePositionJobLinksFromSnapshotAssignments,
  enrichSnapshotContentPositionJobLinks,
} from "./derive-snapshot-position-job-links.js";
import {
  validateSnapshotPositionCapacity,
  isPrimaryActivePositionOnDate,
  isPrimaryActiveJobOnDate,
} from "./org-structure-version-snapshot-assignments.validation.js";

const personName = (person) =>
  [person?.firstName, person?.lastName].filter(Boolean).join(" ").trim() || "کارمند";

const push = (bucket, item) => {
  bucket.push(item);
};

export { detectDepartmentCycle } from "./org-structure-version-hierarchy-cycle.util.js";

/**
 * Snapshot rows where one child has multiple distinct operational primary MANAGERIAL parents at asOfDate.
 * Order-independent (aggregates by child, then unique parent ids).
 */
export const detectSnapshotOperationalPrimaryManagerConflicts = (
  relations,
  asOfDate,
) => {
  const parentsByChild = new Map();

  for (const row of relations) {
    if (row.relationType !== "MANAGERIAL" || row.isPrimary !== true) {
      continue;
    }
    if (
      !isRelationActiveOnDate(
        {
          status: row.status,
          startDate: row.startDate,
          endDate: row.endDate,
        },
        asOfDate,
      )
    ) {
      continue;
    }
    const childId = row.childPositionEntityId;
    const parentId = row.parentPositionEntityId;
    if (!childId || !parentId) {
      continue;
    }
    let parentMap = parentsByChild.get(childId);
    if (!parentMap) {
      parentMap = new Map();
      parentsByChild.set(childId, parentMap);
    }
    const bucket = parentMap.get(parentId) ?? [];
    bucket.push(row.entityId);
    parentMap.set(parentId, bucket);
  }

  const conflicts = [];
  for (const [childPositionEntityId, parentMap] of parentsByChild) {
    if (parentMap.size <= 1) {
      continue;
    }
    const conflictingParents = [...parentMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([parentPositionEntityId, relationEntityIds]) => ({
        parentPositionEntityId,
        relationEntityIds: [...relationEntityIds].sort(),
      }));
    conflicts.push({
      childPositionEntityId,
      conflictingParents,
    });
  }

  conflicts.sort((a, b) =>
    a.childPositionEntityId.localeCompare(b.childPositionEntityId),
  );
  return conflicts;
};

const linkKey = (positionId, jobId) => `${positionId}\0${jobId}`;

const countActiveLiveNotInSnap = (activeIds, snapIdSet) => {
  let count = 0;
  for (const id of activeIds) {
    if (!snapIdSet.has(id)) {
      count += 1;
    }
  }
  return count;
};

export const buildApplyPlan = (content, liveApplyContext) => {
  const {
    liveJobLevelIds = [],
    activeOrgLevelIds = [],
    activeJobFamilyIds = [],
    activeJobIds = [],
    activeDepartmentIds = [],
    activePositionIds = [],
    activeRelationIdsOnEffectiveDate = [],
  } = liveApplyContext ?? {};

  const snapDeptIds = new Set(content.departments.map((row) => row.entityId));
  const snapPosIds = new Set(content.positions.map((row) => row.entityId));
  const snapJobIds = new Set(content.jobs.map((row) => row.entityId));
  const snapFamilyIds = new Set(content.jobFamilies.map((row) => row.entityId));
  const snapLevelIds = new Set(content.jobLevels.map((row) => row.entityId));
  const snapOrgLevelIds = new Set(content.orgLevels.map((row) => row.entityId));
  const snapRelationIds = new Set(content.positionRelations.map((row) => row.entityId));

  const liveJobLevelIdSet = new Set(liveJobLevelIds);
  let jobLevelUpsertNew = 0;
  let jobLevelUpsertExisting = 0;
  for (const row of content.jobLevels) {
    if (liveJobLevelIdSet.has(row.entityId)) {
      jobLevelUpsertExisting += 1;
    } else {
      jobLevelUpsertNew += 1;
    }
  }
  let jobLevelOrphanedInDatabase = 0;
  for (const id of liveJobLevelIds) {
    if (!snapLevelIds.has(id)) {
      jobLevelOrphanedInDatabase += 1;
    }
  }

  return {
    orgLevels: {
      upsert: content.orgLevels.length,
      deactivate: countActiveLiveNotInSnap(activeOrgLevelIds, snapOrgLevelIds),
    },
    jobFamilies: {
      upsert: content.jobFamilies.length,
      deactivate: countActiveLiveNotInSnap(activeJobFamilyIds, snapFamilyIds),
    },
    jobLevels: {
      upsert: content.jobLevels.length,
      added: jobLevelUpsertNew,
      updated: jobLevelUpsertExisting,
      deactivate: 0,
      orphanedInDatabase: jobLevelOrphanedInDatabase,
      policyNote:
        "سطح شغلی خارج از Snapshot حذف یا غیرفعال نمی‌شود؛ فقط در دیتابیس باقی می‌ماند (حفظ FK تاریخی).",
    },
    jobs: {
      upsert: content.jobs.length,
      deactivate: countActiveLiveNotInSnap(activeJobIds, snapJobIds),
    },
    departments: {
      upsert: content.departments.length,
      deactivate: countActiveLiveNotInSnap(activeDepartmentIds, snapDeptIds),
    },
    positions: {
      upsert: content.positions.length,
      deactivate: countActiveLiveNotInSnap(activePositionIds, snapPosIds),
    },
    positionRelations: {
      upsert: content.positionRelations.length,
      close: countActiveLiveNotInSnap(
        activeRelationIdsOnEffectiveDate,
        snapRelationIds,
      ),
      policyNote:
        "فقط روابط MANAGERIAL اصلی (primary) تحت مالکیت Snapshot هستند؛ REPORTING/SUPERVISORY بسته نمی‌شوند.",
    },
    positionJobLinks: buildPositionJobLinksApplyPlan(
      content,
      liveApplyContext?.positionJobRequirements ?? [],
    ),
  };
};

const buildPositionJobLinksApplyPlan = (content, liveRequirements) => {
  const links = content.positionJobLinks ?? [];
  const snapshotKeys = new Set(links.map((row) => snapshotPositionJobLinkIntervalKey(row)));
  const pairsInSnapshot = new Set(
    links.map((row) => `${row.positionEntityId}\0${row.jobEntityId}`),
  );

  let close = 0;
  for (const live of liveRequirements) {
    const pairKey = `${live.positionId}\0${live.jobId}`;
    if (!pairsInSnapshot.has(pairKey)) {
      continue;
    }
    const liveKey = [
      live.positionId,
      live.jobId,
      live.validFrom,
      live.validTo ?? "",
    ].join("\0");
    if (!snapshotKeys.has(liveKey) && live.activeOnEffectiveDate) {
      close += 1;
    }
  }

  return {
    upsert: links.length,
    close,
    policyNote:
      "پیوندهای ساختاری پست–شغل در جدول position_job_requirements؛ فقط جفت‌های موجود در Snapshot مدیریت می‌شوند.",
  };
};

/**
 * @returns {{ critical, warnings, applyPlan, hasBlockingConflicts, snapshotSummary }}
 */
export const runOrgStructurePublishPreflight = async (
  prisma,
  { companyId, versionId, effectiveFrom, content: contentInput = null },
) => {
  const contentRaw =
    contentInput ??
    (await loadOrgStructureVersionSnapshotContent(prisma, { companyId, versionId }));

  const critical = [];
  const warnings = [];
  if (effectiveFrom == null) {
    throw createError(
      "تاریخ مؤثر preflight باید صریحاً مشخص شود (بدون پیش‌فرض خاموش به امروز)",
      500,
      "ORG_STRUCTURE_PREFLIGHT_MISSING_EFFECTIVE_FROM",
    );
  }
  const effectiveDate = toDateOnly(effectiveFrom);
  const content = enrichSnapshotContentPositionJobLinks(contentRaw, {
    asOfDate: effectiveDate,
  });
  const snapshotHasAssignmentRows =
    (content.employeePositionAssignments ?? []).length > 0;

  const positionByEntityId = new Map(content.positions.map((row) => [row.entityId, row]));
  const jobByEntityId = new Map(content.jobs.map((row) => [row.entityId, row]));
  const deptByEntityId = new Map(content.departments.map((row) => [row.entityId, row]));
  const activeSnapPositionIds = new Set(
    content.positions.filter((row) => row.status === "ACTIVE").map((row) => row.entityId),
  );
  const activeSnapJobIds = new Set(
    content.jobs.filter((row) => row.status === "ACTIVE").map((row) => row.entityId),
  );

  if (detectDepartmentCycle(content.departments)) {
    push(critical, {
      kind: "DEPARTMENT_HIERARCHY_CYCLE",
      severity: "critical",
      message: "سلسله‌مراتب واحدها در Snapshot دارای چرخه است.",
    });
  }

  for (const jobIssue of collectSnapshotJobStructuralCriticalIssues(content)) {
    push(critical, jobIssue);
  }

  for (const linkIssue of collectSnapshotPositionJobLinkCriticalIssues(content, {
    asOfDate: effectiveDate,
    positionByEntityId,
    jobByEntityId,
  })) {
    push(critical, linkIssue);
  }

  for (const codeConflict of await collectSnapshotLiveBusinessCodeConflicts(
    prisma,
    companyId,
    content,
  )) {
    push(critical, codeConflict);
  }

  if (detectOperationalManagerialCycle(content.positionRelations, effectiveDate)) {
    push(critical, {
      kind: "POSITION_MANAGERIAL_CYCLE",
      severity: "critical",
      message: "روابط مدیریتی پست‌ها در Snapshot دارای چرخه هستند.",
    });
  }

  for (const conflict of detectSnapshotOperationalPrimaryManagerConflicts(
    content.positionRelations,
    effectiveDate,
  )) {
    const childTitle =
      positionByEntityId.get(conflict.childPositionEntityId)?.title ??
      conflict.childPositionEntityId;
    const parentLabels = conflict.conflictingParents.map((entry) => {
      const title =
        positionByEntityId.get(entry.parentPositionEntityId)?.title ??
        entry.parentPositionEntityId;
      return `«${title}» (${entry.parentPositionEntityId})`;
    });
    push(critical, {
      kind: "POSITION_MANAGERIAL_PRIMARY_CONFLICT",
      severity: "critical",
      childPositionEntityId: conflict.childPositionEntityId,
      childPositionTitle: childTitle,
      conflictingParents: conflict.conflictingParents,
      message: `پست «${childTitle}» در تاریخ مؤثر بیش از یک بالادست مدیریتی primary عملیاتی دارد: ${parentLabels.join("؛ ")}.`,
    });
  }

  for (const dept of content.departments) {
    if (dept.parentEntityId && !deptByEntityId.has(dept.parentEntityId)) {
      push(critical, {
        kind: "SNAPSHOT_BROKEN_DEPARTMENT_PARENT",
        severity: "critical",
        departmentName: dept.name,
        message: `واحد «${dept.name}» به والد ناموجود در Snapshot اشاره می‌کند.`,
      });
    }
    if (
      dept.organizationalLevelEntityId &&
      !content.orgLevels.some((row) => row.entityId === dept.organizationalLevelEntityId)
    ) {
      push(critical, {
        kind: "SNAPSHOT_BROKEN_ORG_LEVEL_REF",
        severity: "critical",
        departmentName: dept.name,
        message: `واحد «${dept.name}» به رده سازمانی ناموجود در Snapshot اشاره می‌کند.`,
      });
    }
    if (dept.managerPositionEntityId) {
      const mgr = positionByEntityId.get(dept.managerPositionEntityId);
      if (!mgr) {
        push(critical, {
          kind: "SNAPSHOT_BROKEN_MANAGER_POSITION",
          severity: "critical",
          departmentName: dept.name,
          message: `واحد «${dept.name}» به پست مدیریتی ناموجود در Snapshot اشاره می‌کند.`,
        });
      } else if (mgr.status !== "ACTIVE") {
        push(warnings, {
          kind: "MANAGER_POSITION_INACTIVE_IN_SNAPSHOT",
          severity: "warning",
          departmentName: dept.name,
          positionTitle: mgr.title,
          message: `پست مدیریتی واحد «${dept.name}» در Snapshot غیرفعال است.`,
        });
      }
    }
  }

  for (const pos of content.positions) {
    if (pos.departmentEntityId && !deptByEntityId.has(pos.departmentEntityId)) {
      push(critical, {
        kind: "SNAPSHOT_BROKEN_POSITION_DEPARTMENT",
        severity: "critical",
        positionTitle: pos.title,
        message: `پست «${pos.title}» به واحد ناموجود در Snapshot اشاره می‌کند.`,
      });
    }
  }

  for (const rel of content.positionRelations) {
    if (!positionByEntityId.has(rel.parentPositionEntityId)) {
      push(critical, {
        kind: "SNAPSHOT_BROKEN_RELATION_PARENT",
        severity: "critical",
        message: `رابطه پست به والد ناموجود در Snapshot اشاره می‌کند.`,
      });
    }
    if (!positionByEntityId.has(rel.childPositionEntityId)) {
      push(critical, {
        kind: "SNAPSHOT_BROKEN_RELATION_CHILD",
        severity: "critical",
        message: `رابطه پست به فرزند ناموجود در Snapshot اشاره می‌کند.`,
      });
    }
  }

  const snapshotEntityIds = [
    ...content.orgLevels.map((row) => row.entityId),
    ...content.departments.map((row) => row.entityId),
    ...content.positions.map((row) => row.entityId),
    ...content.jobs.map((row) => row.entityId),
    ...content.jobFamilies.map((row) => row.entityId),
    ...content.jobLevels.map((row) => row.entityId),
    ...content.positionRelations.map((row) => row.entityId),
  ];

  const existingPositions = await prisma.position.findMany({
    where: { id: { in: snapshotEntityIds } },
    select: { id: true, companyId: true },
  });
  for (const row of existingPositions) {
    if (row.companyId !== companyId) {
      push(critical, {
        kind: "SNAPSHOT_ENTITY_WRONG_COMPANY",
        severity: "critical",
        entityId: row.id,
        message: `شناسه ${row.id} در Snapshot متعلق به شرکت دیگری است.`,
      });
    }
  }

  const [
    positionAssignments,
    jobAssignments,
    livePositions,
    liveApplyIds,
    liveJobLevelIds,
    derivedLinks,
    positionJobRequirementRows,
  ] = await Promise.all([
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
        employeeId: true,
        employee: {
          select: {
            id: true,
            employeeCode: true,
            person: { select: { firstName: true, lastName: true } },
          },
        },
        position: { select: { title: true, departmentId: true } },
      },
    }),
    prisma.employeeJobAssignment.findMany({
      where: { companyId, status: "ACTIVE", isPrimary: true },
      select: {
        id: true,
        jobId: true,
        employeeId: true,
        employee: {
          select: {
            id: true,
            employeeCode: true,
            person: { select: { firstName: true, lastName: true } },
          },
        },
        job: { select: { title: true } },
      },
    }),
    prisma.position.findMany({
      where: { companyId },
      select: { id: true, departmentId: true, capacity: true, status: true, title: true },
    }),
    Promise.all([
      prisma.departmentOrganizationalLevel.findMany({
        where: { companyId, isActive: true },
        select: { id: true },
      }),
      prisma.jobFamily.findMany({
        where: { companyId, status: "ACTIVE" },
        select: { id: true },
      }),
      prisma.job.findMany({
        where: { companyId, status: "ACTIVE" },
        select: { id: true },
      }),
      prisma.department.findMany({
        where: { companyId, status: "ACTIVE" },
        select: { id: true },
      }),
      prisma.position.findMany({
        where: { companyId, status: "ACTIVE" },
        select: { id: true },
      }),
      prisma.positionRelation.findMany({
        where: { companyId },
        select: {
          id: true,
          relationType: true,
          isPrimary: true,
          startDate: true,
          endDate: true,
          status: true,
        },
      }),
    ]).then(
      ([
        orgLevels,
        jobFamilies,
        jobs,
        departments,
        positions,
        positionRelations,
      ]) => ({
        activeOrgLevelIds: orgLevels.map((row) => row.id),
        activeJobFamilyIds: jobFamilies.map((row) => row.id),
        activeJobIds: jobs.map((row) => row.id),
        activeDepartmentIds: departments.map((row) => row.id),
        activePositionIds: positions.map((row) => row.id),
        activeRelationIdsOnEffectiveDate: positionRelations
          .filter((row) => isOrgStructureSnapshotOwnedPositionRelation(row))
          .filter((row) => isRelationActiveOnDate(row, effectiveDate))
          .map((row) => row.id),
      }),
    ),
    prisma.jobLevel.findMany({
      where: { companyId },
      select: { id: true },
    }).then((rows) => rows.map((row) => row.id)),
    listDerivedPositionJobLinks(prisma, { companyId, asOfDate: effectiveDate }),
    prisma.positionJobRequirement.findMany({
      where: { companyId },
      select: {
        id: true,
        positionId: true,
        jobId: true,
        validFrom: true,
        validTo: true,
      },
    }),
  ]);

  const primaryCountByPosition = new Map();
  for (const row of positionAssignments) {
    primaryCountByPosition.set(
      row.positionId,
      (primaryCountByPosition.get(row.positionId) ?? 0) + 1,
    );
  }

  for (const row of positionAssignments) {
    const snap = positionByEntityId.get(row.positionId);
    const employeeLabel = personName(row.employee.person);
    const code = row.employee.employeeCode ? ` (${row.employee.employeeCode})` : "";

    if (!snap) {
      push(critical, {
        kind: "POSITION_ASSIGNMENT_NOT_IN_SNAPSHOT",
        severity: "critical",
        assignmentId: row.id,
        employeeName: employeeLabel + code,
        positionTitle: row.position.title,
        message: `${employeeLabel} انتساب فعال به پست «${row.position.title}» دارد؛ این پست در Snapshot نیست.`,
      });
      continue;
    }
    if (snap.status === "INACTIVE") {
      push(critical, {
        kind: "POSITION_ASSIGNMENT_ON_INACTIVE_SNAPSHOT",
        severity: "critical",
        employeeName: employeeLabel + code,
        positionTitle: snap.title,
        message: `${employeeLabel} به پست «${row.position.title}» انتساب فعال دارد؛ در Snapshot این پست غیرفعال است.`,
      });
    } else if (!activeSnapPositionIds.has(row.positionId)) {
      push(critical, {
        kind: "POSITION_NOT_ACTIVE_IN_SNAPSHOT",
        severity: "critical",
        employeeName: employeeLabel + code,
        positionTitle: snap.title,
        message: `پست «${snap.title}» در Snapshot فعال نیست اما انتساب کارمند فعال وجود دارد.`,
      });
    }

    const snapDeptId = snap.departmentEntityId ?? null;
    const liveDeptId = row.position.departmentId ?? null;
    if (
      snapDeptId !== liveDeptId &&
      snap.status === "ACTIVE" &&
      snapDeptId != null &&
      liveDeptId != null
    ) {
      push(warnings, {
        kind: "POSITION_DEPARTMENT_WILL_CHANGE",
        severity: "warning",
        employeeName: employeeLabel + code,
        positionTitle: snap.title,
        message: `پس از اعمال Snapshot، واحد پست «${snap.title}» تغییر می‌کند؛ انتساب کارمند دست‌نخورده می‌ماند.`,
      });
    }
  }

  for (const row of jobAssignments) {
    const snap = jobByEntityId.get(row.jobId);
    const employeeLabel = personName(row.employee.person);
    const code = row.employee.employeeCode ? ` (${row.employee.employeeCode})` : "";

    if (!snap) {
      push(critical, {
        kind: "JOB_ASSIGNMENT_NOT_IN_SNAPSHOT",
        severity: "critical",
        employeeName: employeeLabel + code,
        jobTitle: row.job.title,
        message: `${employeeLabel} انتساب شغلی فعال «${row.job.title}» دارد؛ این شغل در Snapshot نیست.`,
      });
      continue;
    }
    if (snap.status === "INACTIVE") {
      push(critical, {
        kind: "JOB_ASSIGNMENT_ON_INACTIVE_SNAPSHOT",
        severity: "critical",
        employeeName: employeeLabel + code,
        jobTitle: snap.title,
        message: `${employeeLabel} شغل فعال «${row.job.title}» دارد؛ در Snapshot غیرفعال است.`,
      });
    } else if (!activeSnapJobIds.has(row.jobId)) {
      push(critical, {
        kind: "JOB_NOT_ACTIVE_IN_SNAPSHOT",
        severity: "critical",
        employeeName: employeeLabel + code,
        jobTitle: snap.title,
        message: `شغل «${snap.title}» در Snapshot فعال نیست اما انتساب شغلی فعال وجود دارد.`,
      });
    }
  }

  if (snapshotHasAssignmentRows) {
    validateSnapshotPositionCapacity(content, { asOfDate: effectiveDate }, {
      critical,
      push,
    });
  } else {
    for (const pos of content.positions) {
      const assigned = primaryCountByPosition.get(pos.entityId) ?? 0;
      if (pos.status === "ACTIVE" && assigned > pos.capacity) {
        push(critical, {
          kind: "POSITION_CAPACITY_EXCEEDED",
          severity: "critical",
          positionTitle: pos.title,
          capacity: pos.capacity,
          activeAssignments: assigned,
          message: `پست «${pos.title}»: ${assigned} انتساب فعال PRIMARY بیش از ظرفیت Snapshot (${pos.capacity}) است.`,
        });
      }
    }
  }

  const snapLinkSet = new Set(
    content.positionJobLinks.map((row) =>
      linkKey(row.positionEntityId, row.jobEntityId),
    ),
  );
  const derivedSet = new Set(
    derivedLinks.map((row) => linkKey(row.positionId, row.jobId)),
  );

  if (snapshotHasAssignmentRows) {
    const snapshotDerivedSet = new Set(
      derivePositionJobLinksFromSnapshotAssignments(content, {
        asOfDate: effectiveDate,
      }).map((row) => linkKey(row.positionEntityId, row.jobEntityId)),
    );
    for (const key of derivedSet) {
      if (!snapshotDerivedSet.has(key)) {
        const [positionId, jobId] = key.split("\0");
        const pos = positionByEntityId.get(positionId);
        const job = jobByEntityId.get(jobId);
        push(warnings, {
          kind: "LIVE_DERIVED_LINK_NOT_IN_SNAPSHOT_ASSIGNMENTS",
          severity: "warning",
          positionTitle: pos?.title ?? positionId,
          jobTitle: job?.title ?? jobId,
          message:
            "پیوند مشتق‌شده Live با انتساب‌های Snapshot در تاریخ مؤثر هم‌خوان نیست؛ عملیاتی‌سازی پیوندهای ساختاری را از Snapshot اعمال می‌کند.",
        });
      }
    }
    for (const key of snapshotDerivedSet) {
      if (!derivedSet.has(key)) {
        const [positionId, jobId] = key.split("\0");
        const pos = positionByEntityId.get(positionId);
        const job = jobByEntityId.get(jobId);
        push(warnings, {
          kind: "SNAPSHOT_ASSIGNMENT_LINK_WILL_APPLY",
          severity: "warning",
          positionTitle: pos?.title ?? positionId,
          jobTitle: job?.title ?? jobId,
          message:
            "پیوند پست–شغل از انتساب Snapshot پس از عملیاتی‌سازی در Live ایجاد/به‌روز می‌شود.",
        });
      }
    }

    const livePosByEmployee = new Map(
      positionAssignments.map((row) => [row.employeeId, row]),
    );
    const liveJobByEmployee = new Map(
      jobAssignments.map((row) => [row.employeeId, row]),
    );
    const snapEmployees = new Set([
      ...(content.employeePositionAssignments ?? []).map((row) => row.employeeId),
      ...(content.employeeJobAssignments ?? []).map((row) => row.employeeId),
    ]);
    for (const employeeId of snapEmployees) {
      const snapJob = (content.employeeJobAssignments ?? []).find(
        (row) =>
          row.employeeId === employeeId &&
          isPrimaryActiveJobOnDate(row, effectiveDate),
      );
      const snapPosForEmployee = (content.employeePositionAssignments ?? []).find(
        (row) =>
          row.employeeId === employeeId &&
          isPrimaryActivePositionOnDate(row, effectiveDate),
      );
      const livePos = livePosByEmployee.get(employeeId);
      const liveJob = liveJobByEmployee.get(employeeId);

      if (
        snapPosForEmployee &&
        (!livePos || livePos.positionId !== snapPosForEmployee.positionEntityId)
      ) {
        const label =
          snapPosForEmployee.employeeDisplayName?.trim() ||
          personName(livePos?.employee?.person);
        push(warnings, {
          kind: "ACTIVATE_WILL_RECONCILE_POSITION_ASSIGNMENT",
          severity: "warning",
          employeeName: label,
          positionTitle:
            positionByEntityId.get(snapPosForEmployee.positionEntityId)?.title ??
            snapPosForEmployee.positionEntityId,
          message: `${label}: انتساب پست Live با Snapshot در تاریخ مؤثر فرق دارد؛ عملیاتی‌سازی آن را هم‌تراز می‌کند.`,
        });
      }
      if (snapJob && (!liveJob || liveJob.jobId !== snapJob.jobEntityId)) {
        const label =
          snapJob.employeeDisplayName?.trim() || personName(liveJob?.employee?.person);
        push(warnings, {
          kind: "ACTIVATE_WILL_RECONCILE_JOB_ASSIGNMENT",
          severity: "warning",
          employeeName: label,
          jobTitle: jobByEntityId.get(snapJob.jobEntityId)?.title ?? snapJob.jobEntityId,
          message: `${label}: انتساب شغل Live با Snapshot در تاریخ مؤثر فرق دارد؛ عملیاتی‌سازی آن را هم‌تراز می‌کند.`,
        });
      }
    }
  } else {
    for (const key of derivedSet) {
      if (!snapLinkSet.has(key)) {
        const [positionId, jobId] = key.split("\0");
        const pos = positionByEntityId.get(positionId);
        const job = jobByEntityId.get(jobId);
        push(warnings, {
          kind: "POSITION_JOB_LINK_NOT_IN_SNAPSHOT",
          severity: "warning",
          positionTitle: pos?.title ?? positionId,
          jobTitle: job?.title ?? jobId,
          message:
            "پیوند مشتق‌شده پست–شغل از انتساب‌های فعلی با Snapshot مطابقت ندارد (انتساب‌ها تغییر نمی‌کنند).",
        });
      }
    }
  }

  const snapshotPositionIds = content.positions.map((row) => row.entityId);
  const liveFacetsByPosition = await loadLiveFacetsByPositionId(
    prisma,
    snapshotPositionIds,
  );
  collectSnapshotFacetPreflightIssues(content, liveFacetsByPosition, {
    critical,
    warnings,
    push,
  });

  const livePositionIds = new Set(livePositions.map((row) => row.id));
  for (const id of livePositionIds) {
    if (!positionByEntityId.has(id)) {
      const live = livePositions.find((row) => row.id === id);
      const assigned = primaryCountByPosition.get(id) ?? 0;
      if (assigned === 0 && live?.status === "ACTIVE") {
        push(warnings, {
          kind: "LIVE_POSITION_WILL_DEACTIVATE",
          severity: "warning",
          positionTitle: live.title,
          message: `پست «${live.title}» در Snapshot نیست و پس از انتشار غیرفعال می‌شود.`,
        });
      }
    }
  }

  const applyPlan = buildApplyPlan(content, {
    liveJobLevelIds,
    ...liveApplyIds,
    positionJobRequirements: positionJobRequirementRows.map((row) => ({
      positionId: row.positionId,
      jobId: row.jobId,
      validFrom: toDateOnly(row.validFrom),
      validTo: row.validTo ? toDateOnly(row.validTo) : null,
      activeOnEffectiveDate: isIntervalValidOnDate(row, effectiveDate),
    })),
  });

  return {
    critical,
    warnings,
    applyPlan,
    applyEffectiveAsOf: effectiveDate,
    hasBlockingConflicts: critical.length > 0,
    snapshotSummary: {
      departmentCount: content.departments.length,
      positionCount: content.positions.length,
      jobCount: content.jobs.length,
      activePrimaryPositionAssignments: positionAssignments.length,
      activePrimaryJobAssignments: jobAssignments.length,
    },
  };
};

export const getOrgStructureActivatePreflight = async (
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
      validFrom: true,
    },
  });
  if (!version) {
    throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }

  if (version.status !== "PUBLISHED" && version.status !== "SUPERSEDED") {
    throw createError(
      "پیش‌پرواز عملیاتی‌سازی فقط برای نسخه منتشرشده یا جایگزین‌شده است",
      409,
      "ORG_STRUCTURE_VERSION_INVALID_STATUS_FOR_ACTIVATE_PREFLIGHT",
      { status: version.status },
    );
  }

  if (version.validFrom) {
    assertDecreeValidFromNotFuture(version.validFrom);
  }

  const content = await loadOrgStructureVersionSnapshotContent(prisma, {
    companyId,
    versionId,
  });

  const activationStructural = resolveVersionPreflightStructuralDate(version, {
    phase: PREFLIGHT_PHASE.ACTIVATE,
  });

  const preflight = await runOrgStructurePublishPreflight(prisma, {
    companyId,
    versionId,
    effectiveFrom: activationStructural.date,
    content,
  });

  const versionValidFromIso = version.validFrom ? toDateOnly(version.validFrom) : null;
  const effectiveDatePolicy = buildPreflightDatePolicyNotes({
    draftStructural: activationStructural,
    activationStructural,
    versionValidFromIso,
  });

  return {
    version: {
      id: version.id,
      versionNumber: version.versionNumber,
      title: version.title,
      status: version.status,
      validFrom: versionValidFromIso,
    },
    preflightPhase: "ACTIVATE",
    structuralEffectiveFrom: activationStructural.dateIso,
    structuralEffectiveFromSource: activationStructural.source,
    effectiveDatePolicy,
    applyPlanScope:
      "برنامه اعمال بر اساس تاریخ جاری (روز فعال‌سازی) محاسبه شده؛ این پیش‌پرواز مرجع نهایی قبل از Apply است.",
    ...preflight,
    applyEffectiveAsOf: activationStructural.dateIso,
  };
};

/**
 * پیش‌پرواز انتشار (همان محاسبهٔ داخل تراکنش publish — بدون کش UI).
 */
export const runPublishPreflightForOrgStructureVersion = async (
  prismaOrTx,
  { companyId, versionId, effectiveFrom, content: contentInput = null },
) => {
  const content =
    contentInput ??
    (await loadOrgStructureVersionSnapshotContent(prismaOrTx, {
      companyId,
      versionId,
    }));
  return runOrgStructurePublishPreflight(prismaOrTx, {
    companyId,
    versionId,
    effectiveFrom,
    content,
  });
};

export const getOrgStructurePublishPreflight = async (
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
      validFrom: true,
    },
  });
  if (!version) {
    throw createError("نسخه ساختار سازمانی پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  }

  if (version.status !== "APPROVED") {
    throw createError(
      "پیش‌پرواز انتشار فقط برای نسخه‌های تصویب‌شده (APPROVED) در دسترس است",
      409,
      "ORG_STRUCTURE_VERSION_INVALID_STATUS_FOR_PREFLIGHT",
      { status: version.status },
    );
  }

  if (!version.validFrom) {
    throw createError(
      "نسخه بدون تاریخ اثرگذاری قابل پیش‌پرواز نیست",
      409,
      "ORG_STRUCTURE_VERSION_MISSING_VALID_FROM",
    );
  }

  assertDecreeValidFromNotFuture(version.validFrom);

  const publishStructural = resolveVersionPreflightStructuralDate(version, {
    phase: PREFLIGHT_PHASE.PUBLISH,
  });

  const preflight = await runPublishPreflightForOrgStructureVersion(prisma, {
    companyId,
    versionId,
    effectiveFrom: publishStructural.date,
  });

  const versionValidFromIso = toDateOnly(version.validFrom);
  const activationStructural = resolveVersionPreflightStructuralDate(version, {
    phase: PREFLIGHT_PHASE.ACTIVATE,
  });
  const effectiveDatePolicy = buildPreflightDatePolicyNotes({
    draftStructural: publishStructural,
    activationStructural,
    versionValidFromIso,
  });

  return {
    version: {
      id: version.id,
      versionNumber: version.versionNumber,
      title: version.title,
      status: version.status,
      validFrom: versionValidFromIso,
    },
    preflightPhase: "PUBLISH",
    structuralEffectiveFrom: publishStructural.dateIso,
    structuralEffectiveFromSource: publishStructural.source,
    effectiveDatePolicy,
    applyPlanScope:
      "پیش‌پرواز انتشار و عملیاتی‌سازی هر دو برنامه اعمال را بر اساس روز جاری تقویم (همان تاریخ Apply) محاسبه می‌کنند؛ تاریخ مصوبه فقط متادیتای decree است.",
    ...preflight,
    applyEffectiveAsOf: publishStructural.dateIso,
    decreeValidFrom: versionValidFromIso,
  };
};

export const assertPublishPreflightAllowsPublish = (preflight) => {
  if (preflight.hasBlockingConflicts) {
    throw createError(
      "انتشار به‌دلیل تعارض‌های بحرانی ممکن نیست",
      409,
      "ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED",
      {
        critical: preflight.critical,
        warnings: preflight.warnings,
        applyPlan: preflight.applyPlan,
      },
    );
  }
};