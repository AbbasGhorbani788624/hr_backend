import { createError } from "../../errors/error.js";
import { buildDefinitionSnapshot } from "../goal-definitions/goal-definition.validation.js";
import { resolveEmployeeProfile } from "../profile-resolution/profile-resolution.service.js";
import {
  assertForceSnapshotAllowed,
  assertPositionJobRequirementForSnapshot,
  isStoredProfileSnapshot,
  toDateOnly,
  validateSnapshotAsOfDate,
} from "./evaluation.validation.js";

export const PROFILE_SNAPSHOT_SCHEMA_VERSION = 1;

const buildTraceabilitySnapshot = (goalItem) => ({
  kind: goalItem.kind,
  source: goalItem.source,
  scope: goalItem.scope,
  ownerId: goalItem.ownerId,
  profileId: goalItem.profileId,
  profileVersion: goalItem.profileVersion,
  relationshipType: goalItem.relationshipType,
  definition: goalItem.data,
  capturedAt: new Date().toISOString(),
});

export const buildEvaluationProfileSnapshot = (
  profileResolution,
  { actorUserId, asOfDate },
) => {
  const legacyCompetencyWarnings = (profileResolution.competencies ?? [])
    .filter((line) => !line.profileId)
    .map((line) => ({
      code: "LEGACY_COMPETENCY_WITHOUT_PROFILE",
      competencyLineId: line.data?.id ?? null,
    }));

  return {
    schemaVersion: PROFILE_SNAPSHOT_SCHEMA_VERSION,
    capturedAt: new Date().toISOString(),
    asOfDate,
    resolvedByUserId: actorUserId,
    warnings: legacyCompetencyWarnings,
    profileResolution,
  };
};

const mapLockedAssignmentRow = (row) => ({
  id: row.id,
  companyId: row.company_id,
  cycleId: row.cycle_id,
  evaluateeEmployeeId: row.evaluatee_employee_id,
  evaluatorEmployeeId: row.evaluator_employee_id,
  evaluateePositionAssignmentId: row.evaluatee_position_assignment_id,
  status: row.status,
  snapshot: row.snapshot,
  cycle: {
    id: row.cycle_id,
    companyId: row.cycle_company_id,
    startDate: row.start_date,
    endDate: row.end_date,
    status: row.cycle_status,
  },
});

const lockAssignmentForSnapshot = async (tx, companyId, assignmentId) => {
  const rows = await tx.$queryRaw`
    SELECT
      ea.id,
      ea.company_id,
      ea.cycle_id,
      ea.evaluatee_employee_id,
      ea.evaluator_employee_id,
      ea.evaluatee_position_assignment_id,
      ea.status,
      ea.snapshot,
      ec.company_id AS cycle_company_id,
      ec.start_date,
      ec.end_date,
      ec.status AS cycle_status
    FROM evaluation_assignments ea
    INNER JOIN evaluation_cycles ec
      ON ec.id = ea.cycle_id AND ec.company_id = ea.company_id
    WHERE ea.id = ${assignmentId}::uuid
      AND ea.company_id = ${companyId}::uuid
    FOR UPDATE OF ea
  `;

  if (!Array.isArray(rows) || rows.length === 0) {
    throw createError("تخصیص ارزیابی پیدا نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }

  const assignment = mapLockedAssignmentRow(rows[0]);
  if (assignment.cycle.companyId !== companyId) {
    throw createError("تخصیص ارزیابی پیدا نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  return assignment;
};

const writeSnapshotReplacedAudit = async (tx, {
  companyId,
  userId,
  assignmentId,
  previousSnapshot,
}) => {
  await tx.auditLog.create({
    data: {
      companyId,
      userId,
      action: "EVALUATION_SNAPSHOT_REPLACED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      oldValues: {
        capturedAt: previousSnapshot?.capturedAt ?? null,
        asOfDate: previousSnapshot?.asOfDate ?? null,
        schemaVersion: previousSnapshot?.schemaVersion ?? null,
      },
      newValues: {
        replacedAt: new Date().toISOString(),
      },
    },
  });
};

export const bootstrapPerformanceGoalsFromSnapshotGoals = async (
  tx,
  {
    companyId,
    cycleId,
    employeeId,
    positionAssignmentId,
    assignmentId,
    goals,
    createdById,
  },
) => {
  const created = [];
  const skipped = [];

  for (const goalItem of goals) {
    const definitionId = goalItem.data?.id ?? null;

    if (definitionId) {
      const existing = await tx.performanceGoal.findFirst({
        where: {
          companyId,
          cycleId,
          employeeId,
          goalDefinitionId: definitionId,
        },
        select: { id: true },
      });
      if (existing) {
        skipped.push({ goalDefinitionId: definitionId, reason: "ALREADY_EXISTS" });
        continue;
      }
    }

    const traceSnapshot = buildTraceabilitySnapshot(goalItem);
    const definitionSnapshot = definitionId
      ? {
          ...buildDefinitionSnapshot({
            id: definitionId,
            profileId: goalItem.profileId,
            title: goalItem.data?.title,
            description: goalItem.data?.description ?? null,
            measurementMethod: goalItem.data?.measurementMethod ?? null,
            targetValue: goalItem.data?.targetValue ?? null,
            unit: goalItem.data?.unit ?? null,
            weight: goalItem.data?.weight ?? null,
            priority: goalItem.data?.priority ?? null,
            source: goalItem.source,
            status: "ACTIVE",
          }),
          traceability: {
            scope: goalItem.scope,
            ownerId: goalItem.ownerId,
            profileVersion: goalItem.profileVersion,
            relationshipType: goalItem.relationshipType,
            assignmentId,
          },
        }
      : traceSnapshot;

    try {
      const row = await tx.performanceGoal.create({
        data: {
          companyId,
          cycleId,
          employeeId,
          positionAssignmentId: positionAssignmentId ?? null,
          title: goalItem.data?.title ?? "هدف",
          description: goalItem.data?.description ?? null,
          goalType: "INDIVIDUAL",
          goalDefinitionId: definitionId,
          definitionSnapshot,
          createdById,
          status: "DRAFT",
        },
        select: {
          id: true,
          title: true,
          goalDefinitionId: true,
          definitionSnapshot: true,
        },
      });
      created.push(row);
    } catch (error) {
      if (error?.code === "P2002" && definitionId) {
        skipped.push({ goalDefinitionId: definitionId, reason: "UNIQUE_VIOLATION" });
        continue;
      }
      throw error;
    }
  }

  return { created, skipped, skippedAll: created.length === 0 && skipped.length === goals.length };
};

export const captureAssignmentProfileSnapshot = async (
  prisma,
  {
    companyId,
    assignmentId,
    actorUserId,
    asOfDate: asOfDateInput = null,
    force = false,
    bootstrapGoals = true,
    allowNotApplicableSnapshot = false,
  },
) => {
  return prisma.$transaction(async (tx) => {
    const assignment = await lockAssignmentForSnapshot(tx, companyId, assignmentId);

    const existingSnapshot = assignment.snapshot;
    if (!force && isStoredProfileSnapshot(existingSnapshot)) {
      return {
        assignmentId: assignment.id,
        snapshot: existingSnapshot,
        idempotent: true,
        goalsBootstrap: { created: [], skipped: [], skippedAll: true },
      };
    }

    if (force && isStoredProfileSnapshot(existingSnapshot)) {
      assertForceSnapshotAllowed(assignment, assignment.cycle);
    }

    const defaultAsOf =
      assignment.cycle.startDate instanceof Date
        ? toDateOnly(assignment.cycle.startDate)
        : toDateOnly(assignment.cycle.startDate);
    const asOfDate = validateSnapshotAsOfDate(
      assignment.cycle,
      asOfDateInput ?? defaultAsOf,
    );

    const resolved = await resolveEmployeeProfile(tx, {
      companyId,
      employeeId: assignment.evaluateeEmployeeId,
      actorUserId,
      asOfDate,
    });

    assertPositionJobRequirementForSnapshot(
      resolved.context?.positionJobRequirementStatus,
      { allowNotApplicableSnapshot },
    );

    const snapshotPayload = buildEvaluationProfileSnapshot(resolved, {
      actorUserId,
      asOfDate,
    });

    if (force && isStoredProfileSnapshot(existingSnapshot)) {
      await writeSnapshotReplacedAudit(tx, {
        companyId,
        userId: actorUserId,
        assignmentId: assignment.id,
        previousSnapshot: existingSnapshot,
      });
    }

    const updated = await tx.evaluationAssignment.update({
      where: { id: assignment.id },
      data: { snapshot: snapshotPayload },
      select: { id: true, snapshot: true, evaluateeEmployeeId: true },
    });

    let goalsBootstrap = { created: [], skipped: [], skippedAll: true };
    if (bootstrapGoals) {
      goalsBootstrap = await bootstrapPerformanceGoalsFromSnapshotGoals(tx, {
        companyId,
        cycleId: assignment.cycleId,
        employeeId: assignment.evaluateeEmployeeId,
        positionAssignmentId: assignment.evaluateePositionAssignmentId,
        assignmentId: assignment.id,
        goals: resolved.goals ?? [],
        createdById: actorUserId,
      });
    }

    return {
      assignmentId: updated.id,
      snapshot: updated.snapshot,
      idempotent: false,
      goalsBootstrap,
    };
  });
};