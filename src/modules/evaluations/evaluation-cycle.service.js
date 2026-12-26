import { createError } from "../../errors/error.js";
import { parseDate, parseDateTime } from "../../utils/dates.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import {
  buildTemplateReadinessForRelationships,
  createFinalAdminSnapshotsForActivation,
} from "./evaluation-form-snapshot.service.js";
import { assertCycleScheduleValid } from "./evaluation-phase-schedule.js";
import { mapCycle } from "./evaluation.serialization.js";
import {
  assertNonEmptyEnabledRelationships,
  normalizeEnabledRelationships,
  resolveCycleEnabledRelationships,
} from "./evaluation-enabled-relationships.service.js";
import { notifyParticipantsForActivatedCycle } from "./evaluation-participant-notify.service.js";
import { loadOperationalSummariesByCycleId } from "./evaluation-cycle-operational-summary.service.js";

const cycleInclude = {
  _count: { select: { assignments: true } },
};

const normalizeCycleDateField = (key, value) => {
  if (key === "startDate" || key === "endDate") {
    return parseDate(value);
  }
  if (key.endsWith("EndsAt")) {
    return parseDateTime(value);
  }
  return value;
};

export const createEvaluationCycle = async (prisma, { companyId, body, userId }) => {
  assertCycleScheduleValid(body);

  const cycle = await prisma.$transaction(async (tx) => {
    const last = await tx.evaluationCycle.findFirst({
      where: { companyId },
      orderBy: { cycleNumber: "desc" },
      select: { cycleNumber: true },
    });
    const cycleNumber = (last?.cycleNumber ?? 0) + 1;

    const row = await tx.evaluationCycle.create({
      data: {
        companyId,
        cycleNumber,
        name: body.name,
        description: body.description ?? null,
        purpose: body.purpose ?? null,
        status: "DRAFT",
        startDate: normalizeCycleDateField("startDate", body.startDate),
        endDate: normalizeCycleDateField("endDate", body.endDate),
        initialEndsAt: normalizeCycleDateField("initialEndsAt", body.initialEndsAt),
        duringEndsAt: normalizeCycleDateField("duringEndsAt", body.duringEndsAt),
        finalEndsAt: normalizeCycleDateField("finalEndsAt", body.finalEndsAt),
        formTemplateByRelationship:
          body.formTemplateByRelationship != null
            ? body.formTemplateByRelationship
            : undefined,
        enabledRelationships:
          body.enabledRelationships != null
            ? assertNonEmptyEnabledRelationships(body.enabledRelationships)
            : ["TOP_DOWN"],
        createdById: userId,
      },
      include: cycleInclude,
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_CYCLE_CREATED",
      entityType: "EVALUATION_CYCLE",
      entityId: row.id,
      newValues: { cycleNumber, name: row.name, status: row.status },
    });

    return row;
  });

  return mapCycle(cycle);
};

export const listEvaluationCycles = async (prisma, { companyId, status, search }) => {
  const normalizedSearch = search?.trim() ?? "";
  const pmoMatch = /^PMO-0*(\d+)$/i.exec(normalizedSearch);
  const cycleNumberFilter = pmoMatch
    ? Number(pmoMatch[1])
    : /^\d+$/.test(normalizedSearch)
      ? Number(normalizedSearch)
      : null;

  const rows = await prisma.evaluationCycle.findMany({
    where: {
      companyId,
      ...(status ? { status } : {}),
      ...(normalizedSearch
        ? {
            OR: [
              { name: { contains: normalizedSearch, mode: "insensitive" } },
              { purpose: { contains: normalizedSearch, mode: "insensitive" } },
              ...(cycleNumberFilter != null
                ? [{ cycleNumber: cycleNumberFilter }]
                : []),
            ],
          }
        : {}),
    },
    include: cycleInclude,
    orderBy: [{ cycleNumber: "desc" }],
  });
  const now = new Date();
  const operationalByCycleId = await loadOperationalSummariesByCycleId(prisma, {
    companyId,
    cycles: rows,
    now,
  });
  return rows.map((row) => {
    const mapped = mapCycle(row);
    const operationalSummary = operationalByCycleId.get(row.id) ?? null;
    return operationalSummary
      ? { ...mapped, operationalSummary }
      : mapped;
  });
};

export const getEvaluationCycle = async (prisma, { companyId, cycleId }) => {
  const row = await prisma.evaluationCycle.findFirst({
    where: { id: cycleId, companyId },
    include: cycleInclude,
  });
  if (!row) {
    throw createError("دوره مدیریت عملکرد یافت نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
  }
  const mapped = mapCycle(row);
  const operationalByCycleId = await loadOperationalSummariesByCycleId(prisma, {
    companyId,
    cycles: [row],
  });
  const operationalSummary = operationalByCycleId.get(row.id) ?? null;
  return operationalSummary ? { ...mapped, operationalSummary } : mapped;
};

const editableDraftFields = [
  "name",
  "description",
  "purpose",
  "startDate",
  "endDate",
  "initialEndsAt",
  "duringEndsAt",
  "finalEndsAt",
  "formTemplateByRelationship",
  "enabledRelationships",
];

export const updateEvaluationCycle = async (
  prisma,
  { companyId, cycleId, body, userId },
) => {
  const current = await prisma.evaluationCycle.findFirst({
    where: { id: cycleId, companyId },
  });
  if (!current) {
    throw createError("دوره مدیریت عملکرد یافت نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
  }
  if (current.status !== "DRAFT") {
    throw createError("فقط دوره پیش‌نویس قابل ویرایش است", 409, "CYCLE_NOT_DRAFT");
  }

  const merged = { ...current, ...body };
  assertCycleScheduleValid({
    startDate: merged.startDate,
    endDate: merged.endDate,
    initialEndsAt: merged.initialEndsAt,
    duringEndsAt: merged.duringEndsAt,
    finalEndsAt: merged.finalEndsAt,
  });

  const data = {};
  for (const key of editableDraftFields) {
    if (body[key] === undefined) {
      continue;
    }
    if (key === "formTemplateByRelationship") {
      data.formTemplateByRelationship = body.formTemplateByRelationship ?? {};
      continue;
    }
    if (key === "enabledRelationships") {
      data.enabledRelationships = assertNonEmptyEnabledRelationships(
        body.enabledRelationships,
      );
      continue;
    }
    data[key] = normalizeCycleDateField(key, body[key]);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.evaluationCycle.update({
      where: { id: cycleId },
      data,
      include: cycleInclude,
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_CYCLE_UPDATED",
      entityType: "EVALUATION_CYCLE",
      entityId: cycleId,
      oldValues: {
        name: current.name,
        startDate: current.startDate,
        endDate: current.endDate,
      },
      newValues: data,
    });

    return row;
  });

  return mapCycle(updated);
};

export const deleteEvaluationCycle = async (
  prisma,
  { companyId, cycleId, userId },
) =>
  prisma.$transaction(async (tx) => {
    const cycle = await tx.evaluationCycle.findFirst({
      where: { id: cycleId, companyId },
      select: {
        id: true,
        cycleNumber: true,
        name: true,
        status: true,
      },
    });
    if (!cycle) {
      throw createError(
        "دوره مدیریت عملکرد یافت نشد",
        404,
        "EVALUATION_CYCLE_NOT_FOUND",
      );
    }
    if (cycle.status !== "DRAFT") {
      throw createError(
        "فقط دوره پیش‌نویس قابل حذف است",
        409,
        "CYCLE_NOT_DRAFT",
      );
    }

    const assignments = await tx.evaluationAssignment.deleteMany({
      where: { companyId, cycleId },
    });
    const participants = await tx.evaluationCycleParticipant.deleteMany({
      where: { companyId, cycleId },
    });
    const deleted = await tx.evaluationCycle.deleteMany({
      where: { id: cycleId, companyId, status: "DRAFT" },
    });
    if (deleted.count !== 1) {
      throw createError(
        "وضعیت دوره تغییر کرده است؛ فقط دوره پیش‌نویس قابل حذف است",
        409,
        "CYCLE_NOT_DRAFT",
      );
    }

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_CYCLE_DELETED",
      entityType: "EVALUATION_CYCLE",
      entityId: cycleId,
      oldValues: {
        cycleNumber: cycle.cycleNumber,
        name: cycle.name,
        status: cycle.status,
        assignmentCount: assignments.count,
        participantCount: participants.count,
      },
    });

    return {
      id: cycleId,
      deletedAssignmentCount: assignments.count,
    };
  });

const assertAssignmentsReadyForActivation = async (tx, { companyId, cycleId }) => {
  const assignments = await tx.evaluationAssignment.findMany({
    where: { companyId, cycleId },
  });

  if (assignments.length === 0) {
    throw createError(
      "برای فعال‌سازی حداقل یک تخصیص لازم است",
      422,
      "NO_ASSIGNMENTS",
    );
  }

  for (const row of assignments) {
    if (!row.relationship) {
      throw createError(
        "نوع رابطه برای همه تخصیص‌ها باید مشخص باشد",
        422,
        "ASSIGNMENT_RELATIONSHIP_REQUIRED",
      );
    }
    if (!row.evaluatorEmployeeId && !row.evaluatorExternalContactId) {
      throw createError(
        "ارزیاب برای همه تخصیص‌ها باید تعیین شود",
        422,
        "ASSIGNMENT_EVALUATOR_REQUIRED",
      );
    }
    if (row.relationship === "EXTERNAL_CUSTOMER") {
      const salesDept = await tx.department.findFirst({
        where: { companyId, isSalesUnit: true, status: "ACTIVE" },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true },
      });
      if (!salesDept) {
        throw createError(
          "واحد فروش برای فعال‌سازی ارزیابی مشتری برون‌سازمانی لازم است",
          422,
          "NO_SALES_DEPARTMENT",
        );
      }
    }
  }
};

export const activateEvaluationCycle = async (prisma, { companyId, cycleId, userId }) => {
  const current = await prisma.evaluationCycle.findFirst({
    where: { id: cycleId, companyId },
    select: {
      id: true,
      status: true,
      formTemplateByRelationship: true,
    },
  });
  if (!current) {
    throw createError("دوره مدیریت عملکرد یافت نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
  }
  if (current.status !== "DRAFT") {
    throw createError("فقط دوره پیش‌نویس قابل فعال‌سازی است", 409, "CYCLE_NOT_DRAFT");
  }

  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    await assertAssignmentsReadyForActivation(tx, { companyId, cycleId });

    const assignmentRows = await tx.evaluationAssignment.findMany({
      where: { companyId, cycleId },
    });
    await createFinalAdminSnapshotsForActivation(tx, {
      companyId,
      assignments: assignmentRows,
      formTemplateByRelationship: current.formTemplateByRelationship,
    });

    const cycle = await tx.evaluationCycle.update({
      where: { id: cycleId },
      data: {
        status: "ACTIVE",
        activatedAt: now,
      },
      include: cycleInclude,
    });

    for (const { id } of assignmentRows) {
      await tx.evaluationAssignment.update({
        where: { id },
        data: {
          status: "ACTIVE",
          currentPhase: "INITIAL",
        },
      });

      await tx.evaluationAssignmentPhase.updateMany({
        where: { assignmentId: id, companyId, phase: "INITIAL" },
        data: { status: "OPEN" },
      });
    }

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_CYCLE_ACTIVATED",
      entityType: "EVALUATION_CYCLE",
      entityId: cycleId,
      newValues: { status: "ACTIVE", activatedAt: now.toISOString() },
    });

    await notifyParticipantsForActivatedCycle(tx, {
      companyId,
      cycle,
      assignments: assignmentRows,
    });

    return cycle;
  });

  return mapCycle(updated);
};

export const getCycleActivationReadiness = async (prisma, { companyId, cycleId }) => {
  const cycle = await prisma.evaluationCycle.findFirst({
    where: { id: cycleId, companyId },
    select: {
      id: true,
      status: true,
      formTemplateByRelationship: true,
      enabledRelationships: true,
    },
  });
  if (!cycle) {
    throw createError("دوره مدیریت عملکرد یافت نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
  }

  const assignments = await prisma.evaluationAssignment.findMany({
    where: { companyId, cycleId },
    select: { relationship: true },
  });

  const assignmentRelationships = assignments.map((a) => a.relationship);
  const enabledRelationships = resolveCycleEnabledRelationships(
    cycle.enabledRelationships,
    assignmentRelationships,
  );
  const relationshipsForTemplates = [
    ...new Set([
      ...enabledRelationships,
      ...assignmentRelationships.filter(Boolean),
    ]),
  ];
  const templateReadiness = await buildTemplateReadinessForRelationships(
    prisma,
    companyId,
    relationshipsForTemplates,
    cycle.formTemplateByRelationship,
  );

  const assignmentCountByRelationship = new Map();
  for (const rel of assignmentRelationships) {
    if (!rel) continue;
    assignmentCountByRelationship.set(
      rel,
      (assignmentCountByRelationship.get(rel) ?? 0) + 1,
    );
  }
  const missingEnabledAssignmentRelationships = enabledRelationships.filter(
    (rel) => (assignmentCountByRelationship.get(rel) ?? 0) === 0,
  );

  const missingRelationshipCount = assignments.filter((a) => !a.relationship).length;
  const missingEvaluatorCount = await prisma.evaluationAssignment.count({
    where: {
      companyId,
      cycleId,
      evaluatorEmployeeId: null,
      evaluatorExternalContactId: null,
    },
  });

  const canActivate =
    cycle.status === "DRAFT" &&
    assignments.length > 0 &&
    missingRelationshipCount === 0 &&
    missingEvaluatorCount === 0 &&
    missingEnabledAssignmentRelationships.length === 0 &&
    templateReadiness.canActivate;

  return {
    cycleStatus: cycle.status,
    assignmentCount: assignments.length,
    missingRelationshipCount,
    missingEvaluatorCount,
    enabledRelationships,
    missingEnabledAssignmentRelationships,
    requiredRelationships: templateReadiness.requiredRelationships,
    templatesByRelationship: templateReadiness.templatesByRelationship,
    canActivate,
  };
};