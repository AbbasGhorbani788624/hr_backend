import { createError } from "../../errors/error.js";
import { auditOrgStructureLifecycle } from "../org-structure-lifecycle/org-structure-audit.js";
import { appendOrgStructureSnapshotPartial } from "./snapshot-persist.js";
import { requireEditableDraftVersion } from "./org-structure-version-draft.util.js";
import { loadOrgStructureVersionSnapshotContent } from "./org-structure-version.service.js";
import { loadImportSourceContent } from "./org-structure-version-import-source.service.js";
import {
  IMPORT_SOURCE_KIND,
  assertImportSourceParams,
  expandDepartmentEntityIdsWithAncestors,
  expandJobDependencyEntityIds,
  importIssue,
  jobAssignmentDedupeKey,
  orgLevelIdsRequiredByDepartments,
  positionAssignmentDedupeKey,
  collectPositionRelationEntityIdsForPositions,
} from "./org-structure-version-import.util.js";
import {
  validateImportManagerPositions,
  validateImportPositionCapacityAfterAssignments,
} from "./org-structure-version-snapshot-assignments.validation.js";

const topologicalSortDepartments = (departments) => {
  const byId = new Map(departments.map((row) => [row.entityId, row]));
  const sorted = [];
  const done = new Set();

  const visit = (id) => {
    if (done.has(id)) {
      return;
    }
    const row = byId.get(id);
    if (!row) {
      return;
    }
    if (row.parentEntityId && byId.has(row.parentEntityId)) {
      visit(row.parentEntityId);
    }
    done.add(id);
    sorted.push(row);
  };

  for (const row of departments) {
    visit(row.entityId);
  }
  return sorted;
};

const loadTargetEntityIdSets = async (tx, { companyId, versionId }) => {
  const [
    orgLevels,
    departments,
    positionIdRows,
    jobs,
    jobFamilies,
    jobLevels,
    relations,
    posAssignments,
    targetPositionRows,
    jobAssignments,
  ] = await Promise.all([
    tx.orgStructureVersionOrgLevel.findMany({ where: { versionId, companyId }, select: { entityId: true } }),
    tx.orgStructureVersionDepartment.findMany({ where: { versionId, companyId }, select: { entityId: true } }),
    tx.orgStructureVersionPosition.findMany({ where: { versionId, companyId }, select: { entityId: true } }),
    tx.orgStructureVersionJob.findMany({ where: { versionId, companyId }, select: { entityId: true } }),
    tx.orgStructureVersionJobFamily.findMany({ where: { versionId, companyId }, select: { entityId: true } }),
    tx.orgStructureVersionJobLevel.findMany({ where: { versionId, companyId }, select: { entityId: true } }),
    tx.orgStructureVersionPositionRelation.findMany({ where: { versionId, companyId }, select: { entityId: true } }),
    tx.orgStructureVersionEmployeePositionAssignment.findMany({
      where: { versionId, companyId },
    }),
    tx.orgStructureVersionPosition.findMany({
      where: { versionId, companyId },
      select: { entityId: true, title: true, capacity: true, status: true },
    }),
    tx.orgStructureVersionEmployeeJobAssignment.findMany({
      where: { versionId, companyId },
      select: {
        employeeId: true,
        jobEntityId: true,
        startDate: true,
        sourceLiveAssignmentId: true,
      },
    }),
  ]);

  return {
    orgLevelIds: new Set(orgLevels.map((row) => row.entityId)),
    departmentIds: new Set(departments.map((row) => row.entityId)),
    positionIds: new Set(positionIdRows.map((row) => row.entityId)),
    jobIds: new Set(jobs.map((row) => row.entityId)),
    jobFamilyIds: new Set(jobFamilies.map((row) => row.entityId)),
    jobLevelIds: new Set(jobLevels.map((row) => row.entityId)),
    relationEntityIds: new Set(relations.map((row) => row.entityId)),
    positionAssignmentKeys: new Set(
      posAssignments.map((row) => positionAssignmentDedupeKey(row)),
    ),
    jobAssignmentKeys: new Set(jobAssignments.map((row) => jobAssignmentDedupeKey(row))),
    sourceLivePositionAssignmentIds: new Set(
      posAssignments.map((row) => row.sourceLiveAssignmentId).filter(Boolean),
    ),
    sourceLiveJobAssignmentIds: new Set(
      jobAssignments.map((row) => row.sourceLiveAssignmentId).filter(Boolean),
    ),
    existingPositionAssignments: posAssignments.map((row) => ({
      employeeId: row.employeeId,
      positionEntityId: row.positionEntityId,
      startDate: row.startDate,
      endDate: row.endDate,
      status: row.status,
      isPrimary: row.isPrimary,
    })),
    targetPositions: targetPositionRows,
  };
};

const resolveImportPlan = ({ content, targetSets, selection }) => {
  const issues = [];
  const pushBlocking = (code, message, meta) =>
    issues.push(importIssue("BLOCKING", code, message, meta));

  let departmentEntityIds = [...new Set(selection.departmentEntityIds ?? [])];
  if (selection.includeAncestorDepartments !== false && departmentEntityIds.length > 0) {
    departmentEntityIds = expandDepartmentEntityIdsWithAncestors(
      content.departments,
      departmentEntityIds,
    );
  }

  let jobEntityIds = [...new Set(selection.jobEntityIds ?? [])];
  let jobFamilyEntityIds = [];
  let jobLevelEntityIds = [];
  if (jobEntityIds.length > 0 && selection.includeJobDependencies !== false) {
    const expanded = expandJobDependencyEntityIds(
      content.jobs,
      content.jobFamilies ?? [],
      content.jobLevels ?? [],
      jobEntityIds,
    );
    jobEntityIds = expanded.jobEntityIds;
    jobFamilyEntityIds = expanded.jobFamilyEntityIds;
    jobLevelEntityIds = expanded.jobLevelEntityIds;
  }

  const positionEntityIds = [...new Set(selection.positionEntityIds ?? [])];
  const orgLevelEntityIds = orgLevelIdsRequiredByDepartments(content.departments, departmentEntityIds);

  const availableAfterImport = {
    departmentIds: new Set([...targetSets.departmentIds, ...departmentEntityIds]),
    positionIds: new Set([...targetSets.positionIds, ...positionEntityIds]),
    jobIds: new Set([...targetSets.jobIds, ...jobEntityIds]),
    jobFamilyIds: new Set([...targetSets.jobFamilyIds, ...jobFamilyEntityIds]),
    jobLevelIds: new Set([...targetSets.jobLevelIds, ...jobLevelEntityIds]),
    orgLevelIds: new Set([...targetSets.orgLevelIds, ...orgLevelEntityIds]),
  };

  for (const deptId of departmentEntityIds) {
    const dept = content.departments.find((row) => row.entityId === deptId);
    if (!dept) {
      pushBlocking("IMPORT_DEPARTMENT_NOT_IN_SOURCE", `واحد ${deptId} در منبع Import وجود ندارد`, {
        entityId: deptId,
      });
      continue;
    }
    if (
      dept.parentEntityId &&
      !availableAfterImport.departmentIds.has(dept.parentEntityId)
    ) {
      pushBlocking(
        "IMPORT_DEPARTMENT_PARENT_MISSING",
        `واحد «${dept.name}» به والد وابسته است؛ والد را انتخاب کنید یا از گزینه شامل‌کردن اجداد استفاده کنید`,
        { entityId: deptId, parentEntityId: dept.parentEntityId },
      );
    }
  }

  for (const posId of positionEntityIds) {
    const pos = content.positions.find((row) => row.entityId === posId);
    if (!pos) {
      pushBlocking("IMPORT_POSITION_NOT_IN_SOURCE", `پست ${posId} در منبع Import وجود ندارد`, {
        entityId: posId,
      });
      continue;
    }
    if (
      pos.departmentEntityId &&
      !availableAfterImport.departmentIds.has(pos.departmentEntityId)
    ) {
      pushBlocking(
        "IMPORT_POSITION_DEPARTMENT_MISSING",
        `پست «${pos.title}» به واحد وابسته است؛ واحد مربوطه را Import کنید`,
        { entityId: posId, departmentEntityId: pos.departmentEntityId },
      );
    }
  }

  for (const jobId of jobEntityIds) {
    const job = content.jobs.find((row) => row.entityId === jobId);
    if (!job) {
      pushBlocking("IMPORT_JOB_NOT_IN_SOURCE", `شغل ${jobId} در منبع Import وجود ندارد`, {
        entityId: jobId,
      });
    }
  }

  const relationEntityIds =
    selection.includePositionRelations !== false
      ? collectPositionRelationEntityIdsForPositions(
          content.positionRelations ?? [],
          positionEntityIds,
          [...targetSets.positionIds],
        )
      : [];

  const resolvePositionAssignment = (sourceId) => {
    const rows = content.employeePositionAssignments ?? [];
    if (selection.source === IMPORT_SOURCE_KIND.VERSION) {
      return rows.find((row) => row.id === sourceId);
    }
    return rows.find(
      (row) => row.sourceLiveAssignmentId === sourceId || row.id === sourceId,
    );
  };

  const resolveJobAssignment = (sourceId) => {
    const rows = content.employeeJobAssignments ?? [];
    if (selection.source === IMPORT_SOURCE_KIND.VERSION) {
      return rows.find((row) => row.id === sourceId);
    }
    return rows.find(
      (row) => row.sourceLiveAssignmentId === sourceId || row.id === sourceId,
    );
  };

  const positionAssignmentRows = [];
  for (const sourceId of selection.employeePositionAssignmentIds ?? []) {
    const row = resolvePositionAssignment(sourceId);
    if (!row) {
      pushBlocking(
        "IMPORT_POSITION_ASSIGNMENT_NOT_IN_SOURCE",
        `انتساب پست ${sourceId} در منبع پیدا نشد`,
        { sourceId },
      );
      continue;
    }
    if (!availableAfterImport.positionIds.has(row.positionEntityId)) {
      pushBlocking(
        "IMPORT_POSITION_ASSIGNMENT_TARGET_MISSING",
        `انتساب کارمند «${row.employeeDisplayName}» به پستی اشاره می‌کند که در Draft موجود نیست؛ پست را Import کنید`,
        { sourceId, positionEntityId: row.positionEntityId },
      );
      continue;
    }
    positionAssignmentRows.push(row);
  }

  const jobAssignmentRows = [];
  for (const sourceId of selection.employeeJobAssignmentIds ?? []) {
    const row = resolveJobAssignment(sourceId);
    if (!row) {
      pushBlocking(
        "IMPORT_JOB_ASSIGNMENT_NOT_IN_SOURCE",
        `انتساب شغل ${sourceId} در منبع پیدا نشد`,
        { sourceId },
      );
      continue;
    }
    if (!availableAfterImport.jobIds.has(row.jobEntityId)) {
      pushBlocking(
        "IMPORT_JOB_ASSIGNMENT_TARGET_MISSING",
        `انتساب کارمند «${row.employeeDisplayName}» به شغلی اشاره می‌کند که در Draft موجود نیست؛ شغل را Import کنید`,
        { sourceId, jobEntityId: row.jobEntityId },
      );
      continue;
    }
    jobAssignmentRows.push(row);
  }

  const skipped = {
    orgLevels: [],
    departments: [],
    positions: [],
    jobs: [],
    jobFamilies: [],
    jobLevels: [],
    relations: [],
    positionAssignments: [],
    jobAssignments: [],
  };

  const filterNew = (entityId, targetSet, bucket) => {
    if (targetSet.has(entityId)) {
      skipped[bucket].push(entityId);
      return false;
    }
    return true;
  };

  const orgLevels = content.orgLevels.filter(
    (row) =>
      orgLevelEntityIds.includes(row.entityId) &&
      filterNew(row.entityId, targetSets.orgLevelIds, "orgLevels"),
  );

  const departments = topologicalSortDepartments(
    content.departments.filter(
      (row) =>
        departmentEntityIds.includes(row.entityId) &&
        filterNew(row.entityId, targetSets.departmentIds, "departments"),
    ),
  );

  const jobs = content.jobs.filter(
    (row) =>
      jobEntityIds.includes(row.entityId) &&
      filterNew(row.entityId, targetSets.jobIds, "jobs"),
  );

  const jobFamilies = (content.jobFamilies ?? []).filter(
    (row) =>
      jobFamilyEntityIds.includes(row.entityId) &&
      filterNew(row.entityId, targetSets.jobFamilyIds, "jobFamilies"),
  );

  const jobLevels = (content.jobLevels ?? []).filter(
    (row) =>
      jobLevelEntityIds.includes(row.entityId) &&
      filterNew(row.entityId, targetSets.jobLevelIds, "jobLevels"),
  );

  const positions = content.positions.filter(
    (row) =>
      positionEntityIds.includes(row.entityId) &&
      filterNew(row.entityId, targetSets.positionIds, "positions"),
  );

  const positionRelations = (content.positionRelations ?? []).filter(
    (row) =>
      relationEntityIds.includes(row.entityId) &&
      filterNew(row.entityId, targetSets.relationEntityIds, "relations"),
  );

  const employeePositionAssignments = [];
  for (const row of positionAssignmentRows) {
    const key = positionAssignmentDedupeKey(row);
    if (targetSets.positionAssignmentKeys.has(key)) {
      skipped.positionAssignments.push(key);
      continue;
    }
    if (
      row.sourceLiveAssignmentId &&
      targetSets.sourceLivePositionAssignmentIds.has(row.sourceLiveAssignmentId)
    ) {
      skipped.positionAssignments.push(row.sourceLiveAssignmentId);
      continue;
    }
    employeePositionAssignments.push({
      employeeId: row.employeeId,
      employeeDisplayName: row.employeeDisplayName,
      employeeCode: row.employeeCode ?? null,
      positionEntityId: row.positionEntityId,
      workDepartmentEntityId: row.workDepartmentEntityId ?? null,
      assignmentType: row.assignmentType ?? "PRIMARY",
      isPrimary: row.isPrimary,
      startDate: row.startDate,
      endDate: row.endDate ?? null,
      status: row.status,
      provenance: "IMPORT",
      sourceLiveAssignmentId:
        selection.source === IMPORT_SOURCE_KIND.LIVE
          ? row.sourceLiveAssignmentId ?? row.id ?? null
          : null,
    });
  }

  const employeeJobAssignments = [];
  for (const row of jobAssignmentRows) {
    const key = jobAssignmentDedupeKey(row);
    if (targetSets.jobAssignmentKeys.has(key)) {
      skipped.jobAssignments.push(key);
      continue;
    }
    if (
      row.sourceLiveAssignmentId &&
      targetSets.sourceLiveJobAssignmentIds.has(row.sourceLiveAssignmentId)
    ) {
      skipped.jobAssignments.push(row.sourceLiveAssignmentId);
      continue;
    }
    employeeJobAssignments.push({
      employeeId: row.employeeId,
      employeeDisplayName: row.employeeDisplayName,
      employeeCode: row.employeeCode ?? null,
      jobEntityId: row.jobEntityId,
      isPrimary: row.isPrimary,
      startDate: row.startDate,
      endDate: row.endDate ?? null,
      status: row.status,
      provenance: "IMPORT",
      sourceLiveAssignmentId:
        selection.source === IMPORT_SOURCE_KIND.LIVE
          ? row.sourceLiveAssignmentId ?? row.id ?? null
          : null,
    });
  }

  issues.push(
    ...validateImportManagerPositions(
      content,
      departmentEntityIds,
      availableAfterImport.positionIds,
    ),
  );

  const mergedPositions = new Map(
    (targetSets.targetPositions ?? []).map((row) => [row.entityId, row]),
  );
  for (const row of positions) {
    mergedPositions.set(row.entityId, {
      entityId: row.entityId,
      title: row.title,
      capacity: row.capacity,
      status: row.status,
    });
  }
  const capacityContent = {
    ...content,
    positions: [...mergedPositions.values()].map((row) => ({
      entityId: row.entityId,
      title: row.title,
      capacity: row.capacity ?? 0,
      status: row.status ?? "ACTIVE",
    })),
    captureAsOfDate: content.captureAsOfDate,
  };
  issues.push(
    ...validateImportPositionCapacityAfterAssignments(
      capacityContent,
      targetSets,
      employeePositionAssignments,
      { asOfDate: content.captureAsOfDate },
    ),
  );

  return {
    issues,
    skipped,
    payload: {
      orgLevels,
      departments,
      positions,
      positionRelations,
      jobFamilies,
      jobLevels,
      jobs,
      positionJobLinks: [],
      employeePositionAssignments,
      employeeJobAssignments,
    },
    addedCounts: {
      orgLevels: orgLevels.length,
      departments: departments.length,
      positions: positions.length,
      jobs: jobs.length,
      jobFamilies: jobFamilies.length,
      jobLevels: jobLevels.length,
      positionRelations: positionRelations.length,
      employeePositionAssignments: employeePositionAssignments.length,
      employeeJobAssignments: employeeJobAssignments.length,
    },
  };
};

export const previewOrgStructureDraftImport = async (
  prisma,
  { companyId, versionId, actorUserId, selection },
) => {
  assertImportSourceParams({
    source: selection.source,
    sourceVersionId: selection.sourceVersionId,
  });

  await requireEditableDraftVersion(prisma, { companyId, versionId, actorUserId });

  const loaded = await loadImportSourceContent(prisma, {
    companyId,
    source: selection.source,
    sourceVersionId: selection.sourceVersionId,
    captureAsOfDate: selection.captureAsOfDate,
  });

  const targetSets = await loadTargetEntityIdSets(prisma, { companyId, versionId });
  const plan = resolveImportPlan({
    content: loaded.content,
    targetSets,
    selection: { ...selection, source: loaded.sourceKind },
  });

  const blocking = plan.issues.filter((row) => row.level === "BLOCKING");

  return {
    dryRun: true,
    source: loaded.sourceKind,
    sourceVersionId: loaded.sourceVersionId,
    captureAsOfDate: loaded.captureAsOfDate,
    canApply: blocking.length === 0,
    issues: plan.issues,
    skippedDuplicates: plan.skipped,
    wouldAdd: plan.addedCounts,
  };
};

export const applyOrgStructureDraftImport = async (
  prisma,
  { companyId, versionId, actorUserId, selection },
) => {
  assertImportSourceParams({
    source: selection.source,
    sourceVersionId: selection.sourceVersionId,
  });

  const preview = await previewOrgStructureDraftImport(prisma, {
    companyId,
    versionId,
    actorUserId,
    selection,
  });

  if (!preview.canApply) {
    throw createError(
      "Import به‌دلیل وابستگی‌های برطرف‌نشده ممکن نیست",
      409,
      "ORG_STRUCTURE_IMPORT_BLOCKED",
      { issues: preview.issues },
    );
  }

  const loaded = await loadImportSourceContent(prisma, {
    companyId,
    source: selection.source,
    sourceVersionId: selection.sourceVersionId,
    captureAsOfDate: selection.captureAsOfDate,
  });
  const targetSets = await loadTargetEntityIdSets(prisma, { companyId, versionId });
  const plan = resolveImportPlan({
    content: loaded.content,
    targetSets,
    selection: { ...selection, source: loaded.sourceKind },
  });

  return prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });

    await appendOrgStructureSnapshotPartial(tx, {
      companyId,
      versionId,
      payload: plan.payload,
    });

    await tx.orgStructureVersion.updateMany({
      where: {
        id: versionId,
        companyId,
        source: { in: ["BLANK", "MIXED_IMPORT"] },
      },
      data: { source: "MIXED_IMPORT" },
    });

    await auditOrgStructureLifecycle(tx, {
      companyId,
      userId: actorUserId,
      action: "ORG_STRUCTURE_VERSION_DRAFT_IMPORT",
      entityType: "ORG_STRUCTURE_VERSION",
      entityId: versionId,
      newValues: {
        source: selection.source,
        sourceVersionId: selection.sourceVersionId ?? null,
        added: plan.addedCounts,
        skippedDuplicates: plan.skipped,
      },
    });

    const content = await loadOrgStructureVersionSnapshotContent(tx, {
      companyId,
      versionId,
    });

    return {
      dryRun: false,
      source: loaded.sourceKind,
      sourceVersionId: loaded.sourceVersionId,
      captureAsOfDate: loaded.captureAsOfDate,
      issues: plan.issues,
      skippedDuplicates: plan.skipped,
      added: plan.addedCounts,
      content,
    };
  });
};