import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { buildAssignmentOrgSnapshot } from "./evaluation-org-snapshot.js";
import {
  resolveBottomUpDefaultEvaluatorForEvaluatee,
  resolveBottomUpEvaluateeProposal,
  resolveDefaultTopDownEvaluatorEmployeeId,
  resolveDepartmentManagerEmployeeId,
  resolveTopDownEvaluatorProposal,
  resolveTopDownEvaluatorProposalForMode,
} from "./evaluation-default-evaluator.js";
import { buildPhaseRowsForAssignment } from "./evaluation-phase-schedule.js";
import { mapAssignment } from "./evaluation.serialization.js";
import { assignmentPairKey } from "./evaluation-enabled-relationships.service.js";
import { buildEmployeeOrgContext } from "../org-structure/employee-org-context.service.js";
import {
  normalizeEmail,
  normalizeNullableText,
  normalizeText,
} from "../../utils/text.js";
import { getActiveDepartmentSubtreeIds } from "./evaluation-department-scope.util.js";
import { assertEvaluatorEligibleForAssignment } from "./evaluation-eligible-evaluators.service.js";
import { enrichAssignmentParticipationFields } from "./evaluation-participation-phase-display.js";
import {
  assignmentMayNeedScheduleCatchUp,
  runEvaluationScheduleCatchUpForCompany,
} from "./evaluation-scheduler-catchup.service.js";
import { safeEvaluationNotify } from "./evaluation-notification-dedupe.service.js";
import { notifyAssignmentCreatedIfActiveCycle } from "./evaluation-participant-notify.service.js";
import { UNIT_DELEGATED_ASSIGNMENT_SOURCE } from "./evaluation-cycle-participant-primary.js";
import {
  assertTopDownEvaluateeIsNotCompanyAdmin,
  assertTopDownEvaluateesRemain,
  excludeCompanyAdminEvaluateeIds,
  listCompanyAdminEmployeeIds,
} from "./evaluation-company-admins.service.js";
import {
  ensureCycleParticipantForEvaluatee,
  syncParticipantPrimaryAfterAssignmentChange,
} from "./evaluation-cycle-participant.service.js";
const assignmentInclude = {
  evaluatee: {
    select: {
      id: true,
      employeeCode: true,
      person: { select: { firstName: true, lastName: true } },
    },
  },
  evaluatorEmployee: {
    select: {
      id: true,
      employeeCode: true,
      person: { select: { firstName: true, lastName: true } },
    },
  },
  evaluatorExternal: {
    select: { id: true, displayName: true, email: true },
  },
  phases: { orderBy: { phase: "asc" } },
  cycle: true,
};

export const assertAssignmentEvaluatorValid = ({
  evaluateeEmployeeId,
  evaluatorEmployeeId,
  evaluatorExternalContactId,
}) => {
  const hasEmployee = Boolean(evaluatorEmployeeId);
  const hasExternal = Boolean(evaluatorExternalContactId);
  if (hasEmployee && hasExternal) {
    throw createError(
      "فقط یکی از ارزیاب داخلی یا خارجی مجاز است",
      422,
      "EVALUATOR_CONFLICT",
    );
  }
  if (evaluatorEmployeeId && evaluatorEmployeeId === evaluateeEmployeeId) {
    throw createError("ارزیاب و ارزیابی‌شونده نمی‌توانند یک نفر باشند", 422, "SELF_EVALUATION");
  }
};

const assertCycleAllowsAssignmentEdits = (cycle) => {
  if (cycle.status !== "DRAFT") {
    throw createError(
      "پس از فعال‌سازی دوره امکان تغییر تخصیص نیست",
      409,
      "CYCLE_NOT_DRAFT",
    );
  }
};

const pushBottomUpAllUnitMembersForManager = async (
  prisma,
  {
    companyId,
    managerEmployeeId,
    asOfDate,
    pushBottomUpPair,
  },
) => {
  const context = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId: managerEmployeeId,
    asOfDate,
  });
  const workDepartmentId =
    context.position?.workDepartmentId ?? context.position?.departmentId ?? null;
  if (!workDepartmentId) {
    return 0;
  }
  const deptManagerId = await resolveDepartmentManagerEmployeeId(prisma, {
    companyId,
    departmentId: workDepartmentId,
    asOfDate,
  });
  if (deptManagerId !== managerEmployeeId) {
    return 0;
  }
  const unitMemberIds = await resolveEligibleEmployeeIds(prisma, companyId, {
    departmentIds: [workDepartmentId],
    includeDescendants: false,
    asOfDate,
  });
  let count = 0;
  for (const unitEvaluatorId of unitMemberIds) {
    if (unitEvaluatorId === managerEmployeeId) {
      continue;
    }
    if (
      pushBottomUpPair(
        managerEmployeeId,
        unitEvaluatorId,
        "DEPARTMENT_MANAGER",
      )
    ) {
      count += 1;
    }
  }
  return count;
};

const mapWithConcurrency = async (items, concurrency, mapper) => {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await mapper(items[index], index);
      }
    }),
  );
  return results;
};

export const resolveEligibleEmployeeIds = async (
  prisma,
  companyId,
  {
    departmentIds = [],
    employeeIds = [],
    includeDescendants = true,
    asOfDate = null,
  } = {},
) => {
  const idSet = new Set();

  if (departmentIds.length > 0) {
    const depts = await prisma.department.findMany({
      where: { companyId, id: { in: departmentIds }, status: "ACTIVE" },
      select: { id: true },
    });
    if (depts.length !== departmentIds.length) {
      throw createError("برخی واحدهای سازمانی معتبر نیستند", 422, "INVALID_DEPARTMENT");
    }

    const scopedDepartmentIds = includeDescendants
      ? await getActiveDepartmentSubtreeIds(prisma, companyId, departmentIds)
      : departmentIds;
    const rows = await prisma.employee.findMany({
      where: {
        companyId,
        employmentStatus: "ACTIVE",
        positionAssignments: {
          some: {
            status: "ACTIVE",
            deletedAt: null,
            ...(asOfDate
              ? {
                  AND: [
                    { startDate: { lte: asOfDate } },
                    {
                      OR: [
                        { endDate: null },
                        { endDate: { gte: asOfDate } },
                      ],
                    },
                  ],
                }
              : {}),
            OR: [
              { position: { departmentId: { in: scopedDepartmentIds } } },
              { workDepartmentId: { in: scopedDepartmentIds } },
            ],
          },
        },
      },
      select: { id: true },
    });
    for (const row of rows) {
      idSet.add(row.id);
    }
  }

  if (employeeIds.length > 0) {
    const rows = await prisma.employee.findMany({
      where: {
        companyId,
        employmentStatus: "ACTIVE",
        id: { in: employeeIds },
      },
      select: { id: true },
    });
    if (rows.length !== employeeIds.length) {
      throw createError("برخی کارکنان واجد شرایط نیستند", 422, "INVALID_EMPLOYEE");
    }
    for (const row of rows) {
      idSet.add(row.id);
    }
  }

  if (departmentIds.length === 0 && employeeIds.length === 0) {
    throw createError(
      "حداقل یک منبع انتخاب مشمولین لازم است",
      422,
      "PARTICIPANTS_REQUIRED",
    );
  }

  return [...idSet];
};

const normalizeTopDownDepartmentScopes = (payload) => {
  if (
    Array.isArray(payload.topDownDepartmentScopes) &&
    payload.topDownDepartmentScopes.length > 0
  ) {
    return payload.topDownDepartmentScopes.map((item) => ({
      departmentId: item.departmentId,
      includeDescendants: item.includeDescendants === true,
    }));
  }
  const departmentIds = payload.departmentIds ?? [];
  const includeDescendants =
    payload.includeDescendants ??
    (payload.topDownDelegatedEvaluatorEmployeeId ? true : false);
  return departmentIds.map((departmentId) => ({
    departmentId,
    includeDescendants,
  }));
};

export const createAssignmentForEvaluatee = async (
  tx,
  {
    companyId,
    cycle,
    evaluateeEmployeeId,
    relationship = "TOP_DOWN",
    evaluatorEmployeeId = null,
    evaluatorExternalContactId = null,
    assignmentSource = null,
    resolveDefaultEvaluator = true,
    userId,
  },
) => {
  assertAssignmentEvaluatorValid({
    evaluateeEmployeeId,
    evaluatorEmployeeId,
    evaluatorExternalContactId,
  });

  if (relationship === "TOP_DOWN") {
    await assertTopDownEvaluateeIsNotCompanyAdmin(
      tx,
      companyId,
      evaluateeEmployeeId,
    );
  }

  let evaluatorId = evaluatorEmployeeId;
  let externalId = evaluatorExternalContactId;

  if (
    relationship === "TOP_DOWN" &&
    !evaluatorId &&
    !externalId &&
    resolveDefaultEvaluator
  ) {
    evaluatorId = await resolveDefaultTopDownEvaluatorEmployeeId(tx, {
      companyId,
      evaluateeEmployeeId,
      asOfDate: cycle.startDate,
    });
  }

  assertAssignmentEvaluatorValid({
    evaluateeEmployeeId,
    evaluatorEmployeeId: evaluatorId,
    evaluatorExternalContactId: externalId,
  });

  const orgSnapshotBase = await buildAssignmentOrgSnapshot(tx, {
    companyId,
    employeeId: evaluateeEmployeeId,
    asOfDate: cycle.startDate,
  });
  const orgSnapshot = assignmentSource
    ? { ...orgSnapshotBase, assignmentSource }
    : orgSnapshotBase;

  const { id: cycleParticipantId } = await ensureCycleParticipantForEvaluatee(tx, {
    companyId,
    cycleId: cycle.id,
    evaluateeEmployeeId,
  });

  const assignment = await tx.evaluationAssignment.create({
    data: {
      companyId,
      cycleId: cycle.id,
      cycleParticipantId,
      evaluateeEmployeeId,
      relationship,
      evaluatorEmployeeId: evaluatorId,
      evaluatorExternalContactId: externalId,
      orgSnapshot,
      phases: {
        create: buildPhaseRowsForAssignment(cycle),
      },
    },
    include: assignmentInclude,
  });

  await syncParticipantPrimaryAfterAssignmentChange(tx, {
    companyId,
    cycleParticipantId,
  });

  await writeAuditLog(tx, {
    companyId,
    userId,
    action: "EVALUATION_ASSIGNMENT_CREATED",
    entityType: "EVALUATION_ASSIGNMENT",
    entityId: assignment.id,
    newValues: {
      cycleId: cycle.id,
      evaluateeEmployeeId,
      relationship,
      evaluatorEmployeeId: evaluatorId,
      evaluatorExternalContactId: externalId,
      assignmentSource,
    },
  });

  await safeEvaluationNotify("assignment-created", async () =>
    notifyAssignmentCreatedIfActiveCycle(tx, {
      companyId,
      assignment,
      cycle,
    }),
  );

  return mapAssignment(assignment);
};

export const previewCycleParticipants = async (
  prisma,
  { companyId, cycleId, payload },
) => {
  if (payload.allEligible) {
    throw createError(
      "انتخاب همه کارکنان مجاز نیست؛ واحد یا افراد مشخص را انتخاب کنید",
      422,
      "ALL_EMPLOYEES_NOT_SUPPORTED",
    );
  }
  let asOfDate;
  if (cycleId) {
    const cycle = await prisma.evaluationCycle.findFirst({
      where: { id: cycleId, companyId },
    });
    if (!cycle) {
      throw createError("دوره مدیریت عملکرد یافت نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
    }
    assertCycleAllowsAssignmentEdits(cycle);
    asOfDate = cycle.startDate;
  } else if (payload.startDate) {
    asOfDate = new Date(payload.startDate);
  } else {
    throw createError(
      "تاریخ شروع دوره برای پیش‌نمایش تخصیص لازم است",
      422,
      "START_DATE_REQUIRED",
    );
  }

  const relationship = payload.relationship ?? "TOP_DOWN";
  const assignmentPairs = [];
  let skippedNoValidEvaluatorCount = 0;
  const includeDescendants = payload.includeDescendants ?? true;
  const proposalCache = new Map();
  const departmentManagerCache = new Map();
  const topDownAllEvaluatedByUnitManager =
    payload.topDownAllEvaluatedByUnitManager === true;
  const getTopDownProposal = (evaluateeEmployeeId) => {
    if (!proposalCache.has(evaluateeEmployeeId)) {
      proposalCache.set(
        evaluateeEmployeeId,
        resolveTopDownEvaluatorProposalForMode(prisma, {
          companyId,
          evaluateeEmployeeId,
          asOfDate: asOfDate,
          departmentManagerCache,
          topDownAllEvaluatedByUnitManager,
        }),
      );
    }
    return proposalCache.get(evaluateeEmployeeId);
  };
  const bottomUpWorkDeptCache = new Map();
  const getBottomUpEvaluateeProposal = (evaluatorEmployeeId) => {
    if (!proposalCache.has(`bottom-up:${evaluatorEmployeeId}`)) {
      proposalCache.set(
        `bottom-up:${evaluatorEmployeeId}`,
        resolveBottomUpEvaluateeProposal(prisma, {
          companyId,
          evaluatorEmployeeId,
          asOfDate: asOfDate,
          workDepartmentCache: bottomUpWorkDeptCache,
        }),
      );
    }
    return proposalCache.get(`bottom-up:${evaluatorEmployeeId}`);
  };

  if (relationship === "TOP_DOWN") {
    const departmentIds = payload.departmentIds ?? [];
    const explicitEvaluateeIds = payload.employeeIds ?? [];
    const delegatedEvaluatorEmployeeId =
      payload.topDownDelegatedEvaluatorEmployeeId ?? null;

    if (departmentIds.length === 0 && explicitEvaluateeIds.length === 0) {
      throw createError(
        "حداقل یک واحد سازمانی یا فرد برای ارزیابی انتخاب کنید",
        422,
        "PARTICIPANTS_REQUIRED",
      );
    }

    if (delegatedEvaluatorEmployeeId) {
      const delegated = await prisma.employee.findFirst({
        where: {
          id: delegatedEvaluatorEmployeeId,
          companyId,
          employmentStatus: "ACTIVE",
        },
        select: { id: true },
      });
      if (!delegated) {
        throw createError(
          "ارزیاب انتخاب‌شده فعال نیست یا به این شرکت تعلق ندارد",
          422,
          "INVALID_DELEGATED_EVALUATOR",
        );
      }
    }

    const departmentScopes = normalizeTopDownDepartmentScopes(payload);

    const evaluateeIdSet = new Set();
    if (departmentScopes.length > 0) {
      for (const scope of departmentScopes) {
        const fromDepartments = await resolveEligibleEmployeeIds(
          prisma,
          companyId,
          {
            departmentIds: [scope.departmentId],
            includeDescendants: scope.includeDescendants,
            asOfDate,
          },
        );
        for (const id of fromDepartments) {
          evaluateeIdSet.add(id);
        }
      }
    }
    if (explicitEvaluateeIds.length > 0) {
      const fromEmployees = await resolveEligibleEmployeeIds(prisma, companyId, {
        employeeIds: explicitEvaluateeIds,
        asOfDate,
      });
      for (const id of fromEmployees) {
        evaluateeIdSet.add(id);
      }
    }

    const adminIds = await listCompanyAdminEmployeeIds(prisma, companyId);
    const evaluateeIds = [...evaluateeIdSet].filter((id) => !adminIds.has(id));
    assertTopDownEvaluateesRemain(evaluateeIds);

    if (delegatedEvaluatorEmployeeId) {
      for (const evaluateeEmployeeId of evaluateeIds) {
        if (evaluateeEmployeeId === delegatedEvaluatorEmployeeId) {
          skippedNoValidEvaluatorCount += 1;
          continue;
        }
        assignmentPairs.push({
          evaluateeEmployeeId,
          evaluatorEmployeeId: delegatedEvaluatorEmployeeId,
          source: UNIT_DELEGATED_ASSIGNMENT_SOURCE,
        });
      }
    } else {
      const proposals = await mapWithConcurrency(
        evaluateeIds,
        8,
        getTopDownProposal,
      );
      for (let index = 0; index < evaluateeIds.length; index += 1) {
        const evaluateeEmployeeId = evaluateeIds[index];
        const proposal = proposals[index];
        if (!proposal?.evaluatorEmployeeId) {
          skippedNoValidEvaluatorCount += 1;
          assignmentPairs.push({
            evaluateeEmployeeId,
            evaluatorEmployeeId: null,
            source: proposal?.source ?? "MANUAL",
            warningCode: "EVALUATOR_REQUIRED",
          });
          continue;
        }
        assignmentPairs.push({
          evaluateeEmployeeId,
          evaluatorEmployeeId: proposal.evaluatorEmployeeId,
          source: proposal.source,
        });
      }
    }
  } else if (relationship === "BOTTOM_UP") {
    const departmentIds = payload.departmentIds ?? [];
    const bottomUpPairKeys = new Set();
    const pushBottomUpPair = (
      evaluateeEmployeeId,
      evaluatorEmployeeId,
      source,
    ) => {
      if (
        !evaluateeEmployeeId ||
        !evaluatorEmployeeId ||
        evaluateeEmployeeId === evaluatorEmployeeId
      ) {
        return false;
      }
      const pairKey = `${evaluateeEmployeeId}\0${evaluatorEmployeeId}`;
      if (bottomUpPairKeys.has(pairKey)) {
        return false;
      }
      bottomUpPairKeys.add(pairKey);
      assignmentPairs.push({
        evaluateeEmployeeId,
        evaluatorEmployeeId,
        source,
      });
      return true;
    };

    const explicitEvaluateeIds = payload.employeeIds ?? [];
    if (departmentIds.length > 0 && explicitEvaluateeIds.length === 0) {
      const selectedDepartments = await prisma.department.findMany({
        where: { companyId, id: { in: departmentIds }, status: "ACTIVE" },
        select: { id: true },
      });
      if (selectedDepartments.length !== departmentIds.length) {
        throw createError(
          "برخی واحدهای سازمانی معتبر نیستند",
          422,
          "INVALID_DEPARTMENT",
        );
      }

      const scopedDepartmentIds = includeDescendants
        ? await getActiveDepartmentSubtreeIds(prisma, companyId, departmentIds)
        : departmentIds;
      const [departments, memberIds] = await Promise.all([
        prisma.department.findMany({
          where: {
            companyId,
            id: { in: scopedDepartmentIds },
            status: "ACTIVE",
          },
          select: { id: true },
        }),
        resolveEligibleEmployeeIds(prisma, companyId, {
          departmentIds,
          includeDescendants,
          asOfDate: asOfDate,
        }),
      ]);

      if (payload.bottomUpAllEvaluateUnitManager) {
        for (const departmentId of departmentIds) {
          const managerEmployeeId = await resolveDepartmentManagerEmployeeId(
            prisma,
            {
              companyId,
              departmentId,
              asOfDate: asOfDate,
            },
          );
          if (!managerEmployeeId) {
            skippedNoValidEvaluatorCount += 1;
            continue;
          }
          const unitMemberIds = await resolveEligibleEmployeeIds(
            prisma,
            companyId,
            {
              departmentIds: [departmentId],
              includeDescendants: false,
              asOfDate: asOfDate,
            },
          );
          for (const unitEvaluatorId of unitMemberIds) {
            if (unitEvaluatorId === managerEmployeeId) {
              continue;
            }
            pushBottomUpPair(
              managerEmployeeId,
              unitEvaluatorId,
              "DEPARTMENT_MANAGER",
            );
          }
        }
      } else {
        const memberProposals = await mapWithConcurrency(
          memberIds,
          8,
          getBottomUpEvaluateeProposal,
        );
        const unitManagerIds = new Set();
        for (const departmentId of departmentIds) {
          const managerEmployeeId = await resolveDepartmentManagerEmployeeId(
            prisma,
            {
              companyId,
              departmentId,
              asOfDate: asOfDate,
            },
          );
          if (managerEmployeeId) {
            unitManagerIds.add(managerEmployeeId);
          }
        }
        for (const [index, evaluatorEmployeeId] of memberIds.entries()) {
          if (unitManagerIds.has(evaluatorEmployeeId)) {
            continue;
          }
          const proposal = memberProposals[index];
          const evaluateeEmployeeId = proposal?.evaluateeEmployeeId ?? null;
          const added = pushBottomUpPair(
            evaluateeEmployeeId,
            evaluatorEmployeeId,
            proposal?.source ?? "MANUAL",
          );
          if (!added && !evaluateeEmployeeId) {
            skippedNoValidEvaluatorCount += 1;
          }
        }
      }
    }

    if ((payload.employeeIds ?? []).length > 0) {
      const evaluateeIds = await resolveEligibleEmployeeIds(prisma, companyId, {
        employeeIds: payload.employeeIds,
        asOfDate: asOfDate,
      });
      for (const evaluateeEmployeeId of evaluateeIds) {
        if (payload.bottomUpAllEvaluateUnitManager) {
          await pushBottomUpAllUnitMembersForManager(prisma, {
            companyId,
            managerEmployeeId: evaluateeEmployeeId,
            asOfDate: asOfDate,
            pushBottomUpPair,
          });
          continue;
        }

        const defaultEvaluator = await resolveBottomUpDefaultEvaluatorForEvaluatee(
          prisma,
          {
            companyId,
            evaluateeEmployeeId,
            asOfDate: asOfDate,
          },
        );
        if (!defaultEvaluator?.evaluatorEmployeeId) {
          skippedNoValidEvaluatorCount += 1;
          assignmentPairs.push({
            evaluateeEmployeeId,
            evaluatorEmployeeId: null,
            source: "MANUAL",
            warningCode: "NO_DIRECT_REPORTS",
          });
          continue;
        }
        const added = pushBottomUpPair(
          evaluateeEmployeeId,
          defaultEvaluator.evaluatorEmployeeId,
          defaultEvaluator.source,
        );
        if (!added) {
          skippedNoValidEvaluatorCount += 1;
        }
      }
    }

    if (
      departmentIds.length === 0 &&
      (payload.employeeIds ?? []).length === 0
    ) {
      throw createError(
        "حداقل یک واحد سازمانی یا فرد برای ارزیابی انتخاب کنید",
        422,
        "PARTICIPANTS_REQUIRED",
      );
    }
  } else if (relationship === "PEER" || relationship === "INTERNAL_CUSTOMER") {
    const evaluateeIds = await resolveEligibleEmployeeIds(
      prisma,
      companyId,
      { ...payload, includeDescendants, asOfDate: asOfDate },
    );
    for (const evaluateeEmployeeId of evaluateeIds) {
      assignmentPairs.push({
        evaluateeEmployeeId,
        evaluatorEmployeeId: null,
        source: "MANUAL",
        warningCode: "EVALUATOR_REQUIRED",
      });
      skippedNoValidEvaluatorCount += 1;
    }
  } else if (relationship === "EXTERNAL_CUSTOMER") {
    const salesDepartment = await prisma.department.findFirst({
      where: { companyId, isSalesUnit: true, status: "ACTIVE" },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    if (!salesDepartment) {
      throw createError(
        "برای ارزیابی مشتری خارجی، ابتدا واحد فروش را تعریف کنید",
        422,
        "NO_SALES_DEPARTMENT",
      );
    }

    const evaluateeIds = await resolveEligibleEmployeeIds(prisma, companyId, {
      departmentIds: payload.departmentIds,
      employeeIds: payload.employeeIds,
      includeDescendants: payload.includeDescendants ?? false,
      asOfDate: asOfDate,
    });
    if (evaluateeIds.length === 0) {
      throw createError(
        "حداقل یک واحد سازمانی یا فرد برای ارزیابی انتخاب کنید",
        422,
        "PARTICIPANTS_REQUIRED",
      );
    }

    for (const evaluateeEmployeeId of evaluateeIds) {
      assignmentPairs.push({
        evaluateeEmployeeId,
        evaluatorEmployeeId: null,
        source: "MANUAL",
        warningCode: "EVALUATOR_REQUIRED",
      });
      skippedNoValidEvaluatorCount += 1;
    }
  }

  const pairKey = (pair, externalContactId = null) =>
    `${pair.evaluateeEmployeeId}:${pair.evaluatorEmployeeId ?? ""}:${pair.evaluatorExternalContactId ?? externalContactId ?? ""}`;
  const uniquePairs = new Map(
    assignmentPairs.map((pair) => [
      pairKey(pair),
      pair,
    ]),
  );
  const pairs = [...uniquePairs.values()];
  const participantIds = [
    ...new Set(
      pairs.flatMap((pair) =>
        [pair.evaluateeEmployeeId, pair.evaluatorEmployeeId].filter(Boolean),
      ),
    ),
  ];
  const activeParticipants = await prisma.employee.findMany({
    where: {
      companyId,
      id: { in: participantIds },
      employmentStatus: "ACTIVE",
    },
    select: {
      id: true,
      employeeCode: true,
      person: { select: { firstName: true, lastName: true } },
    },
  });
  const activeParticipantIds = new Set(
    activeParticipants.map((employee) => employee.id),
  );
  const activeParticipantById = new Map(
    activeParticipants.map((employee) => [
      employee.id,
      {
        id: employee.id,
        employeeCode: employee.employeeCode,
        name: `${employee.person?.firstName ?? ""} ${employee.person?.lastName ?? ""}`.trim(),
      },
    ]),
  );
  const eligiblePairs = pairs.filter(
    (pair) =>
      activeParticipantIds.has(pair.evaluateeEmployeeId) &&
      (!pair.evaluatorEmployeeId ||
        activeParticipantIds.has(pair.evaluatorEmployeeId)),
  );
  skippedNoValidEvaluatorCount += pairs.length - eligiblePairs.length;

  const assignments = eligiblePairs.map((pair) => ({
    ...pair,
    evaluatee: activeParticipantById.get(pair.evaluateeEmployeeId) ?? null,
    evaluator: pair.evaluatorEmployeeId
      ? activeParticipantById.get(pair.evaluatorEmployeeId) ?? null
      : null,
    source: pair.source ?? "MANUAL",
    status:
      pair.evaluatorEmployeeId || pair.evaluatorExternalContactId
        ? "VALID"
        : "INCOMPLETE",
    warningCode:
      pair.evaluatorEmployeeId || pair.evaluatorExternalContactId
        ? null
        : pair.warningCode ?? "EVALUATOR_REQUIRED",
  }));

  const evaluateeIds = new Set(
    assignments.map((pair) => pair.evaluateeEmployeeId),
  );
  const evaluatorIds = new Set(
    assignments
      .map((pair) => pair.evaluatorEmployeeId)
      .filter(Boolean),
  );
  return {
    relationship,
    assignments,
    warnings:
      ["TOP_DOWN", "BOTTOM_UP"].includes(relationship) &&
      skippedNoValidEvaluatorCount > 0
        ? [{ code: "MISSING_EVALUATORS", count: skippedNoValidEvaluatorCount }]
        : [],
    summary: {
      evaluateeCount: evaluateeIds.size,
      uniqueEvaluatorCount: evaluatorIds.size,
      assignmentCount: assignments.length,
      validCount: assignments.filter((item) => item.status === "VALID").length,
      incompleteCount: assignments.filter((item) => item.status !== "VALID")
        .length,
    },
  };
};

export const syncCycleParticipants = async (
  prisma,
  { companyId, cycleId, payload, userId },
) => {
  if (payload.allEligible) {
    throw createError(
      "انتخاب همه کارکنان مجاز نیست؛ واحد یا افراد مشخص را انتخاب کنید",
      422,
      "ALL_EMPLOYEES_NOT_SUPPORTED",
    );
  }
  const cycle = await prisma.evaluationCycle.findFirst({
    where: { id: cycleId, companyId },
  });
  if (!cycle) {
    throw createError("دوره مدیریت عملکرد یافت نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
  }
  assertCycleAllowsAssignmentEdits(cycle);

  const relationship = payload.relationship;
  if (
    ![
      "TOP_DOWN",
      "BOTTOM_UP",
      "PEER",
      "INTERNAL_CUSTOMER",
      "EXTERNAL_CUSTOMER",
    ].includes(relationship)
  ) {
    throw createError("روش ارزیابی معتبر نیست", 422, "INVALID_RELATIONSHIP");
  }
  let requestedAssignments = payload.assignments ?? [];
  if (relationship === "TOP_DOWN") {
    const adminIds = await listCompanyAdminEmployeeIds(prisma, companyId);
    const withoutCompanyAdmins = requestedAssignments.filter(
      (item) => !adminIds.has(item.evaluateeEmployeeId),
    );
    if (requestedAssignments.length > 0 && withoutCompanyAdmins.length === 0) {
      assertTopDownEvaluateesRemain([]);
    }
    requestedAssignments = withoutCompanyAdmins;
  }
  if (requestedAssignments.length === 0) {
    throw createError(
      "برای ثبت، حداقل یک تخصیص کامل و بازبینی‌شده لازم است",
      422,
      "ASSIGNMENTS_REQUIRED",
    );
  }

  const evaluateeIds = new Set();
  const participantIds = new Set();
  const normalizedPairs = [];
  const seenPairKeys = new Set();

  for (const item of requestedAssignments) {
    const evaluateeEmployeeId = item.evaluateeEmployeeId;
    const evaluatorEmployeeId = item.evaluatorEmployeeId ?? null;
    const source = item.source ?? "MANUAL";
    if (
      !["TOP_DOWN", "BOTTOM_UP"].includes(relationship) &&
      source !== "MANUAL"
    ) {
      throw createError(
        "منبع تخصیص برای این روش باید انتخاب دستی باشد",
        422,
        "INVALID_ASSIGNMENT_SOURCE",
      );
    }
    const externalInput = item.externalContact
      ? {
          displayName: normalizeText(item.externalContact.displayName),
          email: normalizeEmail(item.externalContact.email),
          organization: normalizeNullableText(item.externalContact.organization),
          phone: normalizeNullableText(item.externalContact.phone),
        }
      : null;

    if (!evaluateeEmployeeId) {
      throw createError(
        "ارزیابی‌شونده هر تخصیص الزامی است",
        422,
        "EVALUATEE_REQUIRED",
      );
    }

    evaluateeIds.add(evaluateeEmployeeId);
    participantIds.add(evaluateeEmployeeId);

    if (!evaluatorEmployeeId || externalInput) {
      throw createError(
        "برای هر تخصیص باید یک ارزیاب داخلی انتخاب شود",
        422,
        "EVALUATOR_REQUIRED",
      );
    }
    assertAssignmentEvaluatorValid({
      evaluateeEmployeeId,
      evaluatorEmployeeId,
      evaluatorExternalContactId: null,
    });
    participantIds.add(evaluatorEmployeeId);

    const pairKey = assignmentPairKey({
      relationship,
      evaluateeEmployeeId,
      evaluatorEmployeeId,
    });
    if (seenPairKeys.has(pairKey)) {
      throw createError(
        "تخصیص تکراری برای این روش ارزیابی است",
        422,
        "DUPLICATE_ASSIGNMENT",
      );
    }
    seenPairKeys.add(pairKey);
    normalizedPairs.push({
      evaluateeEmployeeId,
      evaluatorEmployeeId,
      externalInput,
      source,
    });
  }

  const activeParticipants = await prisma.employee.findMany({
    where: {
      companyId,
      id: { in: [...participantIds] },
      employmentStatus: "ACTIVE",
    },
    select: { id: true },
  });
  const activeParticipantIds = new Set(
    activeParticipants.map((employee) => employee.id),
  );
  if ([...participantIds].some((id) => !activeParticipantIds.has(id))) {
    throw createError(
      "ارزیابی‌شونده یا ارزیاب غیرفعال است یا به این شرکت تعلق ندارد",
      422,
      "INVALID_PARTICIPANT",
    );
  }

  if (relationship === "EXTERNAL_CUSTOMER") {
    const salesDepartment = await prisma.department.findFirst({
      where: { companyId, isSalesUnit: true, status: "ACTIVE" },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    if (!salesDepartment) {
      throw createError(
        "برای ارزیابی مشتری خارجی، ابتدا واحد فروش را تعریف کنید",
        422,
        "NO_SALES_DEPARTMENT",
      );
    }
    const salesEmployeeIds = new Set(
      await resolveEligibleEmployeeIds(prisma, companyId, {
        departmentIds: [salesDepartment.id],
        includeDescendants: true,
        asOfDate: cycle.startDate,
      }),
    );
    for (const item of normalizedPairs) {
      if (!salesEmployeeIds.has(item.evaluatorEmployeeId)) {
        throw createError(
          "ارزیاب مشتری خارجی باید از واحد فروش باشد",
          422,
          "INVALID_SALES_EVALUATOR",
        );
      }
    }
  }

  const proposalCache = new Map();
  const departmentManagerCache = new Map();
  const bottomUpWorkDeptCache = new Map();
  const topDownAllEvaluatedByUnitManager =
    payload.topDownAllEvaluatedByUnitManager === true;
  const selectionDepartmentIds = payload.departmentIds ?? [];
  const getTopDownProposal = (evaluateeEmployeeId) => {
    if (!proposalCache.has(evaluateeEmployeeId)) {
      proposalCache.set(
        evaluateeEmployeeId,
        resolveTopDownEvaluatorProposalForMode(prisma, {
          companyId,
          evaluateeEmployeeId,
          asOfDate: cycle.startDate,
          departmentManagerCache,
          topDownAllEvaluatedByUnitManager,
        }),
      );
    }
    return proposalCache.get(evaluateeEmployeeId);
  };
  const getBottomUpEvaluateeProposal = (evaluatorEmployeeId) => {
    const cacheKey = `bottom-up:${evaluatorEmployeeId}`;
    if (!proposalCache.has(cacheKey)) {
      proposalCache.set(
        cacheKey,
        resolveBottomUpEvaluateeProposal(prisma, {
          companyId,
          evaluatorEmployeeId,
          asOfDate: cycle.startDate,
          workDepartmentCache: bottomUpWorkDeptCache,
        }),
      );
    }
    return proposalCache.get(cacheKey);
  };

  for (const item of normalizedPairs) {
    if (!item.evaluatorEmployeeId) {
      continue;
    }

    const evaluatorMustMatchBottomUpProposal =
      relationship === "BOTTOM_UP" &&
      item.source !== "MANUAL" &&
      item.source !== "DEPARTMENT_MANAGER";
    const evaluatorMustMatchProposal =
      relationship === "TOP_DOWN" &&
      item.source !== "MANUAL" &&
      item.source !== UNIT_DELEGATED_ASSIGNMENT_SOURCE;
    if (evaluatorMustMatchBottomUpProposal || evaluatorMustMatchProposal) {
      if (evaluatorMustMatchBottomUpProposal) {
        const currentProposal = await getBottomUpEvaluateeProposal(
          item.evaluatorEmployeeId,
        );
        const sourceChanged =
          item.source !== "MANUAL" &&
          item.source !== currentProposal?.source;
        if (
          !currentProposal?.evaluateeEmployeeId ||
          item.evaluateeEmployeeId !== currentProposal.evaluateeEmployeeId ||
          sourceChanged
        ) {
          throw createError(
            "رابطه مدیریتی از زمان پیش‌نمایش تغییر کرده یا معتبر نیست؛ تخصیص‌ها را دوباره بررسی کنید",
            409,
            "REPORTING_RELATIONSHIP_CHANGED",
          );
        }
      } else {
        const currentProposal = await getTopDownProposal(item.evaluateeEmployeeId);
        const sourceChanged =
          item.source !== "MANUAL" &&
          item.source !== currentProposal?.source;
        if (
          !currentProposal?.evaluatorEmployeeId ||
          item.evaluatorEmployeeId !== currentProposal.evaluatorEmployeeId ||
          sourceChanged
        ) {
          throw createError(
            "رابطه مدیریتی از زمان پیش‌نمایش تغییر کرده یا معتبر نیست؛ تخصیص‌ها را دوباره بررسی کنید",
            409,
            "REPORTING_RELATIONSHIP_CHANGED",
          );
        }
      }
    }

    if (
      (relationship === "TOP_DOWN" ||
        relationship === "BOTTOM_UP" ||
        relationship === "PEER" ||
        relationship === "INTERNAL_CUSTOMER" ||
        relationship === "EXTERNAL_CUSTOMER") &&
      item.evaluatorEmployeeId &&
      item.source !== UNIT_DELEGATED_ASSIGNMENT_SOURCE
    ) {
      await assertEvaluatorEligibleForAssignment(prisma, {
        companyId,
        evaluateeEmployeeId: item.evaluateeEmployeeId,
        evaluatorEmployeeId: item.evaluatorEmployeeId,
        relationship,
        asOfDate: cycle.startDate,
        departmentIds: selectionDepartmentIds,
        currentEvaluatorId:
          relationship === "BOTTOM_UP" ? item.evaluatorEmployeeId : null,
        topDownAllEvaluatedByUnitManager:
          relationship === "TOP_DOWN" ? topDownAllEvaluatedByUnitManager : false,
      });
    }
  }

  const existing = await prisma.evaluationAssignment.findMany({
    where: { companyId, cycleId },
    select: {
      relationship: true,
      evaluateeEmployeeId: true,
      evaluatorEmployeeId: true,
      evaluatorExternal: { select: { email: true } },
    },
  });
  const existingKeys = new Set(
    existing.map((item) =>
      assignmentPairKey({
        relationship: item.relationship,
        evaluateeEmployeeId: item.evaluateeEmployeeId,
        evaluatorEmployeeId: item.evaluatorEmployeeId,
        externalEmail: item.evaluatorExternal
          ? normalizeEmail(item.evaluatorExternal.email)
          : null,
      }),
    ),
  );
  let skippedExistingCount = 0;
  const created = await prisma.$transaction(async (tx) => {
    const results = [];
    for (const item of normalizedPairs) {
      const pairKey = assignmentPairKey({
        relationship,
        evaluateeEmployeeId: item.evaluateeEmployeeId,
        evaluatorEmployeeId: item.evaluatorEmployeeId,
        externalEmail: item.externalInput
          ? item.externalInput.email
          : null,
      });
      if (existingKeys.has(pairKey)) {
        skippedExistingCount += 1;
        continue;
      }

      let evaluatorExternalContactId = null;
      if (item.externalInput) {
        const contact = await tx.evaluationExternalContact.upsert({
          where: {
            companyId_email: {
              companyId,
              email: item.externalInput.email,
            },
          },
          create: {
            companyId,
            ...item.externalInput,
          },
          update: {
            ...item.externalInput,
            isActive: true,
          },
        });
        evaluatorExternalContactId = contact.id;
      }

      results.push(
        await createAssignmentForEvaluatee(tx, {
          companyId,
          cycle,
          evaluateeEmployeeId: item.evaluateeEmployeeId,
          evaluatorEmployeeId: item.evaluatorEmployeeId,
          evaluatorExternalContactId,
          relationship,
          assignmentSource: item.source,
          resolveDefaultEvaluator: false,
          userId,
        }),
      );
      existingKeys.add(pairKey);
    }

    const participantIds = new Set(results.map((row) => row.cycleParticipantId).filter(Boolean));
    for (const cycleParticipantId of participantIds) {
      await syncParticipantPrimaryAfterAssignmentChange(tx, {
        companyId,
        cycleParticipantId,
      });
    }

    return results;
  });

  return {
    addedCount: created.length,
    skippedExistingCount,
    assignments: created,
  };
};

export const listAssignmentsForCycle = async (prisma, { companyId, cycleId }) => {
  const cycle = await prisma.evaluationCycle.findFirst({
    where: { id: cycleId, companyId },
    select: { id: true },
  });
  if (!cycle) {
    throw createError("دوره مدیریت عملکرد یافت نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
  }

  const rows = await prisma.evaluationAssignment.findMany({
    where: { companyId, cycleId },
    include: assignmentInclude,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  return rows.map(mapAssignment);
};

export const getAssignmentById = async (
  prisma,
  {
    companyId,
    assignmentId,
    includeFinalFormSnapshot = false,
    now = new Date(),
    runScheduleCatchUp = runEvaluationScheduleCatchUpForCompany,
  },
) => {
  const loadRow = () =>
    prisma.evaluationAssignment.findFirst({
      where: { id: assignmentId, companyId },
      include: {
        ...assignmentInclude,
        ...(includeFinalFormSnapshot
          ? { formSnapshots: { where: { kind: "FINAL_EVALUATION" } } }
          : {}),
      },
    });

  let row = await loadRow();
  if (!row) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }

  if (assignmentMayNeedScheduleCatchUp(mapAssignment(row), now)) {
    await runScheduleCatchUp(prisma, { companyId, userId: null, now });
    row = await loadRow();
    if (!row) {
      throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
    }
  }

  return enrichAssignmentParticipationFields(mapAssignment(row), now);
};

export const updateAssignment = async (
  prisma,
  { companyId, assignmentId, patch, userId },
) => {
  const current = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    include: { cycle: true },
  });
  if (!current) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  assertCycleAllowsAssignmentEdits(current.cycle);

  const relationship = patch.relationship ?? current.relationship;
  let evaluatorEmployeeId =
    patch.evaluatorEmployeeId !== undefined
      ? patch.evaluatorEmployeeId
      : current.evaluatorEmployeeId;
  let evaluatorExternalContactId =
    patch.evaluatorExternalContactId !== undefined
      ? patch.evaluatorExternalContactId
      : current.evaluatorExternalContactId;

  if (patch.clearEvaluator) {
    evaluatorEmployeeId = null;
    evaluatorExternalContactId = null;
  }

  if (patch.evaluatorEmployeeId !== undefined && patch.evaluatorEmployeeId !== null) {
    evaluatorExternalContactId = null;
  }
  if (patch.evaluatorExternalContactId !== undefined && patch.evaluatorExternalContactId !== null) {
    evaluatorEmployeeId = null;
  }

  if (evaluatorEmployeeId) {
    const employee = await prisma.employee.findFirst({
      where: { id: evaluatorEmployeeId, companyId, employmentStatus: "ACTIVE" },
      select: { id: true },
    });
    if (!employee) {
      throw createError("ارزیاب داخلی معتبر نیست", 422, "INVALID_EVALUATOR");
    }
  }

  if (evaluatorExternalContactId) {
    const contact = await prisma.evaluationExternalContact.findFirst({
      where: { id: evaluatorExternalContactId, companyId, isActive: true },
      select: { id: true },
    });
    if (!contact) {
      throw createError("ارزیاب خارجی معتبر نیست", 422, "INVALID_EXTERNAL_EVALUATOR");
    }
  }

  if (!evaluatorEmployeeId) {
    throw createError(
      "برای ثبت تخصیص، ارزیاب باید مشخص باشد",
      422,
      "EVALUATOR_REQUIRED",
    );
  }

  if (relationship === "BOTTOM_UP" && evaluatorEmployeeId) {
    const assignmentSource = patch.source ?? current.orgSnapshot?.assignmentSource;
    if (
      assignmentSource !== "MANUAL" &&
      assignmentSource !== "DEPARTMENT_MANAGER"
    ) {
      const proposal = await resolveBottomUpEvaluateeProposal(prisma, {
        companyId,
        evaluatorEmployeeId,
        asOfDate: current.cycle.startDate,
      });
      if (proposal?.evaluateeEmployeeId !== current.evaluateeEmployeeId) {
        throw createError(
          "ارزیاب با مافوق شغلی پیش‌فرض در همان واحد هم‌خوان نیست",
          422,
          "INVALID_REPORTING_RELATIONSHIP",
        );
      }
    }
  }

  if (
    (relationship === "TOP_DOWN" ||
      relationship === "BOTTOM_UP" ||
      relationship === "PEER" ||
      relationship === "INTERNAL_CUSTOMER" ||
      relationship === "EXTERNAL_CUSTOMER") &&
    evaluatorEmployeeId
  ) {
    await assertEvaluatorEligibleForAssignment(prisma, {
      companyId,
      evaluateeEmployeeId: current.evaluateeEmployeeId,
      evaluatorEmployeeId,
      relationship,
      asOfDate: current.cycle.startDate,
      departmentIds: [],
      currentEvaluatorId:
        relationship === "BOTTOM_UP" ? evaluatorEmployeeId : null,
      topDownAllEvaluatedByUnitManager: false,
    });
  }

  assertAssignmentEvaluatorValid({
    evaluateeEmployeeId: current.evaluateeEmployeeId,
    evaluatorEmployeeId,
    evaluatorExternalContactId,
  });

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.evaluationAssignment.update({
      where: { id: assignmentId },
      data: {
        relationship,
        evaluatorEmployeeId,
        evaluatorExternalContactId,
        orgSnapshot: {
          ...(current.orgSnapshot &&
          typeof current.orgSnapshot === "object" &&
          !Array.isArray(current.orgSnapshot)
            ? current.orgSnapshot
            : {}),
          assignmentSource: "MANUAL",
        },
      },
      include: assignmentInclude,
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_ASSIGNMENT_UPDATED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      oldValues: {
        relationship: current.relationship,
        evaluatorEmployeeId: current.evaluatorEmployeeId,
        evaluatorExternalContactId: current.evaluatorExternalContactId,
      },
      newValues: {
        relationship,
        evaluatorEmployeeId,
        evaluatorExternalContactId,
      },
    });

    return row;
  });

  return mapAssignment(updated);
};

export const deleteAssignment = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const current = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    include: { cycle: true },
  });
  if (!current) {
    throw createError(
      "تخصیص ارزیابی یافت نشد",
      404,
      "EVALUATION_ASSIGNMENT_NOT_FOUND",
    );
  }
  assertCycleAllowsAssignmentEdits(current.cycle);

  await prisma.$transaction(async (tx) => {
    await tx.evaluationAssignment.delete({ where: { id: assignmentId } });
    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_ASSIGNMENT_DELETED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      oldValues: {
        cycleId: current.cycleId,
        evaluateeEmployeeId: current.evaluateeEmployeeId,
        evaluatorEmployeeId: current.evaluatorEmployeeId,
        evaluatorExternalContactId: current.evaluatorExternalContactId,
      },
    });
  });

  return { deleted: true, assignmentId };
};