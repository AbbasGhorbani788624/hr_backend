import {
  FACET_KIND_CONFIG,
  assertNoDuplicateSnapshotIds,
  getSnapshotFacetId,
  resolveSnapshotFacetMatch,
} from "./org-structure-facet-snapshot.util.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import {
  syncDepartmentStructureInterval,
  syncJobFamilyStructureInterval,
  syncJobLevelStructureInterval,
  syncJobStructureInterval,
  syncOrgLevelStructureInterval,
  syncPositionStructureInterval,
} from "../org-structure-temporal/structure-intervals.service.js";
import {
  closePositionFacetInterval,
  syncPositionAuthorityInterval,
  syncPositionConditionInterval,
  syncPositionResponsibilityInterval,
} from "../org-structure-temporal/position-facet-intervals.service.js";
import {
  addCalendarDays,
  isRelationActiveOnDate,
  parseRelationDate,
  validateRelationDateRange,
} from "../positions/position-relation-interval.js";
import { isOrgStructureSnapshotOwnedPositionRelation } from "./org-structure-position-relation-snapshot.util.js";
import { applySnapshotPositionJobLinksToLive } from "./org-structure-version-apply-position-job-links.service.js";

const topologicalSort = (items, { idKey, parentKey }) => {
  const byId = new Map(items.map((row) => [row[idKey], row]));
  const sorted = [];
  const visiting = new Set();
  const done = new Set();

  const visit = (id) => {
    if (!id || done.has(id)) {
      return;
    }
    if (visiting.has(id)) {
      throw new Error("HIERARCHY_CYCLE");
    }
    visiting.add(id);
    const row = byId.get(id);
    const parent = row?.[parentKey];
    if (parent && byId.has(parent)) {
      visit(parent);
    }
    visiting.delete(id);
    if (!done.has(id) && row) {
      done.add(id);
      sorted.push(row);
    }
  };

  for (const row of items) {
    visit(row[idKey]);
  }
  return sorted;
};

const applyOrgLevels = async (tx, companyId, content, effectiveFrom) => {
  const snapIds = new Set(content.orgLevels.map((row) => row.entityId));
  for (const row of content.orgLevels) {
    const data = {
      name: row.name,
      code: row.code,
      rank: row.rank,
      description: row.description ?? null,
      isActive: row.isActive === true,
    };
    const existing = await tx.departmentOrganizationalLevel.findFirst({
      where: { id: row.entityId, companyId },
      select: { id: true },
    });
    const level = existing
      ? await tx.departmentOrganizationalLevel.update({
          where: { id: row.entityId },
          data,
        })
      : await tx.departmentOrganizationalLevel.create({
          data: { id: row.entityId, companyId, ...data },
        });
    await syncOrgLevelStructureInterval(tx, {
      companyId,
      level,
      effectiveFrom,
    });
  }

  const live = await tx.departmentOrganizationalLevel.findMany({
    where: { companyId, isActive: true },
    select: { id: true, name: true, code: true, rank: true, isActive: true },
  });
  for (const row of live) {
    if (snapIds.has(row.id)) {
      continue;
    }
    const updated = await tx.departmentOrganizationalLevel.update({
      where: { id: row.id },
      data: { isActive: false },
    });
    await syncOrgLevelStructureInterval(tx, {
      companyId,
      level: updated,
      effectiveFrom,
    });
  }
};

const applyJobFamilies = async (tx, companyId, content, effectiveFrom) => {
  const snapIds = new Set(content.jobFamilies.map((row) => row.entityId));
  const ordered = topologicalSort(content.jobFamilies, {
    idKey: "entityId",
    parentKey: "parentEntityId",
  });

  for (const row of ordered) {
    const data = {
      name: row.name,
      code: row.code ?? null,
      description: row.description ?? null,
      parentId: row.parentEntityId ?? null,
      status: row.status,
    };
    const existing = await tx.jobFamily.findFirst({
      where: { id: row.entityId, companyId },
      select: { id: true },
    });
    const jobFamily = existing
      ? await tx.jobFamily.update({ where: { id: row.entityId }, data })
      : await tx.jobFamily.create({
          data: { id: row.entityId, companyId, ...data },
        });
    await syncJobFamilyStructureInterval(tx, {
      companyId,
      jobFamily,
      effectiveFrom,
    });
  }

  const live = await tx.jobFamily.findMany({
    where: { companyId, status: "ACTIVE" },
    select: { id: true, name: true, code: true, parentId: true, status: true },
  });
  for (const row of live) {
    if (snapIds.has(row.id)) {
      continue;
    }
    const updated = await tx.jobFamily.update({
      where: { id: row.id },
      data: { status: "INACTIVE" },
    });
    await syncJobFamilyStructureInterval(tx, {
      companyId,
      jobFamily: updated,
      effectiveFrom,
    });
  }
};

const applyJobLevels = async (tx, companyId, content, effectiveFrom) => {
  const snapIds = new Set(content.jobLevels.map((row) => row.entityId));
  for (const row of content.jobLevels) {
    const data = {
      name: row.name,
      code: row.code ?? null,
      rank: row.rank,
      description: row.description ?? null,
    };
    const existing = await tx.jobLevel.findFirst({
      where: { id: row.entityId, companyId },
      select: { id: true },
    });
    const jobLevel = existing
      ? await tx.jobLevel.update({ where: { id: row.entityId }, data })
      : await tx.jobLevel.create({
          data: { id: row.entityId, companyId, ...data },
        });
    await syncJobLevelStructureInterval(tx, {
      companyId,
      jobLevel,
      effectiveFrom,
    });
  }

  const live = await tx.jobLevel.findMany({ where: { companyId }, select: { id: true } });
  for (const row of live) {
    if (!snapIds.has(row.id)) {
      // سیاست JobLevel: خارج از Snapshot حذف/غیرفعال نمی‌شود — یتیم‌ها برای FK و تاریخچه می‌مانند.
    }
  }
};

const applyJobs = async (tx, companyId, content, effectiveFrom) => {
  const snapIds = new Set(content.jobs.map((row) => row.entityId));
  const ordered = topologicalSort(content.jobs, {
    idKey: "entityId",
    parentKey: "parentJobEntityId",
  });

  for (const row of ordered) {
    const data = {
      title: row.title,
      code: row.code ?? null,
      purpose: row.purpose ?? null,
      supplementaryDescription: row.supplementaryDescription ?? null,
      qualificationConditions: row.qualificationConditions ?? null,
      jobFamilyId: row.jobFamilyEntityId ?? null,
      jobLevelId: row.jobLevelEntityId ?? null,
      parentJobId: row.parentJobEntityId ?? null,
      status: row.status,
    };
    const existing = await tx.job.findFirst({
      where: { id: row.entityId, companyId },
      select: { id: true },
    });
    const job = existing
      ? await tx.job.update({ where: { id: row.entityId }, data })
      : await tx.job.create({ data: { id: row.entityId, companyId, ...data } });
    await syncJobStructureInterval(tx, { companyId, job, effectiveFrom });
  }

  const live = await tx.job.findMany({
    where: { companyId, status: "ACTIVE" },
    select: {
      id: true,
      title: true,
      code: true,
      jobFamilyId: true,
      jobLevelId: true,
      parentJobId: true,
      status: true,
    },
  });
  for (const row of live) {
    if (snapIds.has(row.id)) {
      continue;
    }
    const updated = await tx.job.update({
      where: { id: row.id },
      data: { status: "INACTIVE" },
    });
    await syncJobStructureInterval(tx, { companyId, job: updated, effectiveFrom });
  }
};

const departmentSnapshotRowData = (row) => ({
  name: row.name,
  code: row.code ?? null,
  description: row.description ?? null,
  mission: row.mission ?? null,
  process: row.process ?? null,
  supplementaryDescription: row.supplementaryDescription ?? null,
  parentId: row.parentEntityId ?? null,
  organizationalLevelId: row.organizationalLevelEntityId ?? null,
  unitRole: row.unitRole ?? null,
  isSalesUnit: row.isSalesUnit === true,
  status: row.status,
});

/** واحدها برای FK پست‌ها — بدون مدیر و بدون sync interval (یک rollover پس از اعمال پست‌ها). */
const applyDepartmentsStructureRows = async (tx, companyId, content) => {
  const ordered = topologicalSort(content.departments, {
    idKey: "entityId",
    parentKey: "parentEntityId",
  });

  for (const row of ordered) {
    const data = departmentSnapshotRowData(row);
    const existing = await tx.department.findFirst({
      where: { id: row.entityId, companyId },
      select: { id: true },
    });
    if (existing) {
      await tx.department.update({ where: { id: row.entityId }, data });
    } else {
      await tx.department.create({
        data: {
          id: row.entityId,
          companyId,
          managerPositionId: null,
          ...data,
        },
      });
    }
  }
};

/** مدیر واحد + یک sync interval نهایی؛ غیرفعال‌سازی یتیم‌ها. */
const applyDepartmentsManagersAndIntervals = async (
  tx,
  companyId,
  content,
  effectiveFrom,
) => {
  const snapIds = new Set(content.departments.map((row) => row.entityId));
  const ordered = topologicalSort(content.departments, {
    idKey: "entityId",
    parentKey: "parentEntityId",
  });

  for (const row of ordered) {
    await tx.department.update({
      where: { id: row.entityId },
      data: {
        managerPositionId: row.managerPositionEntityId ?? null,
      },
    });
    const department = await tx.department.findFirst({
      where: { id: row.entityId, companyId },
    });
    if (department) {
      await syncDepartmentStructureInterval(tx, {
        companyId,
        department,
        effectiveFrom,
      });
    }
  }

  const live = await tx.department.findMany({
    where: { companyId, status: "ACTIVE" },
    select: { id: true },
  });
  for (const row of live) {
    if (snapIds.has(row.id)) {
      continue;
    }
    const updated = await tx.department.update({
      where: { id: row.id },
      data: { status: "INACTIVE", managerPositionId: null },
    });
    await syncDepartmentStructureInterval(tx, {
      companyId,
      department: updated,
      effectiveFrom,
    });
  }
};

const applyPositions = async (tx, companyId, content, effectiveFrom) => {
  const snapIds = new Set(content.positions.map((row) => row.entityId));

  for (const row of content.positions) {
    const data = {
      departmentId: row.departmentEntityId ?? null,
      title: row.title,
      positionCode: row.positionCode,
      purpose: row.purpose ?? null,
      description: row.description ?? null,
      positionType: row.positionType ?? null,
      managementLevel: row.managementLevel ?? null,
      capacity: row.capacity,
      isManagerial: row.isManagerial === true,
      status: row.status,
    };
    const existing = await tx.position.findFirst({
      where: { id: row.entityId, companyId },
      select: { id: true },
    });
    const position = existing
      ? await tx.position.update({ where: { id: row.entityId }, data })
      : await tx.position.create({ data: { id: row.entityId, companyId, ...data } });
    await syncPositionStructureInterval(tx, {
      companyId,
      position,
      effectiveFrom,
    });
    await applyPositionFacets(tx, companyId, row.entityId, row, effectiveFrom);
  }

  const live = await tx.position.findMany({
    where: { companyId, status: "ACTIVE" },
    select: {
      id: true,
      departmentId: true,
      title: true,
      positionCode: true,
      purpose: true,
      description: true,
      positionType: true,
      managementLevel: true,
      capacity: true,
      isManagerial: true,
      status: true,
    },
  });
  for (const row of live) {
    if (snapIds.has(row.id)) {
      continue;
    }
    const updated = await tx.position.update({
      where: { id: row.id },
      data: { status: "INACTIVE" },
    });
    await syncPositionStructureInterval(tx, {
      companyId,
      position: updated,
      effectiveFrom,
    });
  }
};

const buildFacetPayload = (kind, row) => {
  if (kind === "responsibility") {
    return {
      title: row.title,
      description: row.description ?? null,
      importance: row.importance ?? "MEDIUM",
      expectedResult: row.expectedResult ?? null,
      measurementMethod: row.measurementMethod ?? null,
      weight: row.weight ?? null,
      status: "ACTIVE",
    };
  }
  if (kind === "authority") {
    return {
      title: row.title,
      description: row.description ?? null,
      authorityType: row.authorityType,
      limitValue: row.limitValue ?? null,
      status: "ACTIVE",
    };
  }
  return {
    conditionType: row.conditionType,
    title: row.title,
    description: row.description ?? null,
    minimumValue: row.minimumValue ?? null,
    isMandatory: row.isMandatory === true,
    priority: row.priority ?? null,
  };
};

const applyPositionFacets = async (tx, companyId, positionId, snapPosition, effectiveFrom) => {
  const positionTitle = snapPosition.title ?? positionId;

  const [liveResp, liveAuth, liveCond] = await Promise.all([
    tx.positionResponsibility.findMany({ where: { positionId } }),
    tx.positionAuthority.findMany({ where: { positionId } }),
    tx.positionCondition.findMany({ where: { positionId } }),
  ]);

  const runKind = async (kind, desired, liveRows) => {
    const config = FACET_KIND_CONFIG[kind];
    const { idField } = config;

    assertNoDuplicateSnapshotIds(desired, {
      idField,
      facetLabel: config.label,
      positionTitle,
    });

    const retainedIds = new Set();
    const delegate =
      kind === "responsibility"
        ? "positionResponsibility"
        : kind === "authority"
          ? "positionAuthority"
          : "positionCondition";
    const syncInterval =
      kind === "responsibility"
        ? syncPositionResponsibilityInterval
        : kind === "authority"
          ? syncPositionAuthorityInterval
          : syncPositionConditionInterval;
    const intervalEntity =
      kind === "responsibility"
        ? "responsibility"
        : kind === "authority"
          ? "authority"
          : "condition";

    for (const row of desired) {
      const match = resolveSnapshotFacetMatch(row, liveRows, {
        idField,
        keyFn: config.keyFn,
        facetLabel: config.label,
        positionId,
        positionTitle,
        throwOnAmbiguous: true,
      });
      const payload = buildFacetPayload(kind, row);
      const snapId = getSnapshotFacetId(row, idField);
      const saved = match
        ? await tx[delegate].update({
            where: { id: match.id },
            data: payload,
          })
        : await tx[delegate].create({
            data: {
              ...(snapId ? { id: snapId } : {}),
              positionId,
              ...payload,
            },
          });
      retainedIds.add(saved.id);
      await syncInterval(tx, {
        companyId,
        [intervalEntity]: saved,
        effectiveFrom,
      });
    }

    if (kind === "condition") {
      for (const row of liveRows) {
        if (retainedIds.has(row.id)) {
          continue;
        }
        await closePositionFacetInterval(tx, {
          delegate: "positionConditionInterval",
          entityIdField: "conditionId",
          entityId: row.id,
          companyId,
          effectiveFrom,
        });
      }
      return;
    }

    for (const row of liveRows) {
      if (row.status !== "ACTIVE") {
        continue;
      }
      if (retainedIds.has(row.id)) {
        continue;
      }
      const inactive = await tx[delegate].update({
        where: { id: row.id },
        data: { status: "INACTIVE" },
      });
      await syncInterval(tx, {
        companyId,
        [intervalEntity]: inactive,
        effectiveFrom,
      });
    }
  };

  await runKind("responsibility", snapPosition.responsibilities ?? [], liveResp);
  await runKind("authority", snapPosition.authorities ?? [], liveAuth);
  await runKind("condition", snapPosition.conditions ?? [], liveCond);
};

const applyPositionRelations = async (tx, companyId, content, effectiveFrom) => {
  const snapIds = new Set(content.positionRelations.map((row) => row.entityId));
  const effectiveIso = toDateOnly(effectiveFrom);
  const prevEndIso = addCalendarDays(effectiveIso, -1);

  for (const row of content.positionRelations) {
    const startDate = parseRelationDate(row.startDate);
    const endDate = row.endDate ? parseRelationDate(row.endDate) : null;
    validateRelationDateRange(startDate, endDate);

    const data = {
      companyId,
      parentPositionId: row.parentPositionEntityId,
      childPositionId: row.childPositionEntityId,
      relationType: row.relationType,
      isPrimary: row.isPrimary === true,
      startDate,
      endDate,
      status: row.status,
    };

    const existing = await tx.positionRelation.findFirst({
      where: { id: row.entityId, companyId },
      select: { id: true },
    });
    if (existing) {
      await tx.positionRelation.update({
        where: { id: row.entityId },
        data,
      });
    } else {
      await tx.positionRelation.create({
        data: { id: row.entityId, ...data },
      });
    }
  }

  const live = await tx.positionRelation.findMany({
    where: { companyId },
    select: {
      id: true,
      relationType: true,
      isPrimary: true,
      startDate: true,
      endDate: true,
      status: true,
    },
  });

  for (const rel of live) {
    if (snapIds.has(rel.id)) {
      continue;
    }
    if (!isOrgStructureSnapshotOwnedPositionRelation(rel)) {
      continue;
    }
    if (!isRelationActiveOnDate(rel, effectiveIso)) {
      continue;
    }
    const endDate = parseRelationDate(prevEndIso);
    validateRelationDateRange(rel.startDate, endDate);
    await tx.positionRelation.update({
      where: { id: rel.id },
      data: {
        endDate,
        status: "INACTIVE",
      },
    });
  }
};

/**
 * هم‌راستاسازی ساختار عملیاتی با محتوای Snapshot (درون تراکنش publish).
 * شناسهٔ عملیاتی = entityId ردیف Snapshot؛ شناسه‌های جدید فقط وقتی entity در زنده نبود با همان UUID ساخته می‌شوند.
 */
export const applyOrgStructureSnapshotToLive = async (
  tx,
  { companyId, content, effectiveFrom, actorUserId = null },
) => {
  const eff = toDateOnly(effectiveFrom);

  await applyOrgLevels(tx, companyId, content, eff);
  await applyJobFamilies(tx, companyId, content, eff);
  await applyJobLevels(tx, companyId, content, eff);
  await applyJobs(tx, companyId, content, eff);
  await applyDepartmentsStructureRows(tx, companyId, content);
  await applyPositions(tx, companyId, content, eff);
  await applyDepartmentsManagersAndIntervals(tx, companyId, content, eff);
  await applyPositionRelations(tx, companyId, content, eff);
  const positionJobLinksApply = await applySnapshotPositionJobLinksToLive(
    tx,
    companyId,
    content,
    eff,
  );

  return {
    appliedAt: new Date().toISOString(),
    effectiveFrom: eff,
    actorUserId,
    entityMappingPolicy: "SNAPSHOT_ENTITY_ID_IS_LIVE_ID",
    positionJobLinks: positionJobLinksApply,
  };
};