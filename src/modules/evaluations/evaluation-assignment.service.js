import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { buildAssignmentOrgSnapshot } from "./evaluation-org-snapshot.js";
import {
  resolveDefaultTopDownEvaluatorEmployeeId,
  resolveDepartmentManagerEmployeeId,
  resolveTopDownEvaluatorProposal,
} from "./evaluation-default-evaluator.js";
import { buildPhaseRowsForAssignment } from "./evaluation-phase-schedule.js";
import { mapAssignment } from "./evaluation.serialization.js";
import { buildEmployeeOrgContext } from "../org-structure/employee-org-context.service.js";
import {
  normalizeEmail,
  normalizeNullableText,
  normalizeText,
} from "../../utils/text.js";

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

const getActiveDepartmentSubtreeIds = async (
  prisma,
  companyId,
  rootDepartmentIds,
) => {
  const rows = await prisma.department.findMany({
    where: { companyId, status: "ACTIVE" },
    select: { id: true, parentId: true },
  });
  const activeDepartmentIds = new Set(rows.map((row) => row.id));
  const childrenByParent = new Map();
  for (const row of rows) {
    const children = childrenByParent.get(row.parentId) ?? [];
    children.push(row.id);
    childrenByParent.set(row.parentId, children);
  }

  const result = new Set();
  const queue = [...rootDepartmentIds];
  for (let index = 0; index < queue.length; index += 1) {
    const currentId = queue[index];
    if (result.has(currentId) || !activeDepartmentIds.has(currentId)) {
      continue;
    }
    result.add(currentId);
    queue.push(...(childrenByParent.get(currentId) ?? []));
  }
  return [...result];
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

  const assignment = await tx.evaluationAssignment.create({
    data: {
      companyId,
      cycleId: cycle.id,
      evaluateeEmployeeId,
      relationship,
      evaluatorEmployeeId: evaluatorId,
      evaluatorExternalContactId: externalId,
      orgSnapshot,
      phases: {
        create: buildPhaseRowsForAssignment(cycle).map((p) => ({
          companyId,
          ...p,
        })),
      },
    },
    include: assignmentInclude,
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
  const cycle = await prisma.evaluationCycle.findFirst({
    where: { id: cycleId, companyId },
  });
  if (!cycle) {
    throw createError("دوره ارزیابی یافت نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
  }
  assertCycleAllowsAssignmentEdits(cycle);

  const relationship = payload.relationship ?? "TOP_DOWN";
  const assignmentPairs = [];
  let skippedNoValidEvaluatorCount = 0;
  const includeDescendants = payload.includeDescendants ?? true;
  const proposalCache = new Map();
  const departmentManagerCache = new Map();
  const getTopDownProposal = (evaluateeEmployeeId) => {
    if (!proposalCache.has(evaluateeEmployeeId)) {
      proposalCache.set(
        evaluateeEmployeeId,
        resolveTopDownEvaluatorProposal(prisma, {
          companyId,
          evaluateeEmployeeId,
          asOfDate: cycle.startDate,
          departmentManagerCache,
        }),
      );
    }
    return proposalCache.get(evaluateeEmployeeId);
  };

  if (relationship === "TOP_DOWN") {
    const evaluateeIds = await resolveEligibleEmployeeIds(
      prisma,
      companyId,
      { ...payload, asOfDate: cycle.startDate },
    );
    const proposals = await mapWithConcurrency(
      evaluateeIds,
      8,
      getTopDownProposal,
    );
    for (const [index, evaluateeEmployeeId] of evaluateeIds.entries()) {
      const proposal = proposals[index];
      assignmentPairs.push({
        evaluateeEmployeeId,
        evaluatorEmployeeId: proposal?.evaluatorEmployeeId ?? null,
        source: proposal?.source ?? "MANUAL",
        warningCode: proposal ? null : "EVALUATOR_REQUIRED",
      });
      if (!proposal) {
        skippedNoValidEvaluatorCount += 1;
      }
    }
  } else if (relationship === "BOTTOM_UP") {
    const departmentIds = payload.departmentIds ?? [];
    if (departmentIds.length > 0) {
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
          asOfDate: cycle.startDate,
        }),
      ]);
      const managerIds = new Set();
      for (const department of departments) {
        const managerEmployeeId = await resolveDepartmentManagerEmployeeId(
          prisma,
          {
            companyId,
            departmentId: department.id,
            asOfDate: cycle.startDate,
          },
        );
        if (!managerEmployeeId) {
          skippedNoValidEvaluatorCount += 1;
          continue;
        }
        managerIds.add(managerEmployeeId);
      }

      const memberProposals = await mapWithConcurrency(
        memberIds,
        8,
        getTopDownProposal,
      );
      const reportsByManager = new Map();
      for (const [index, evaluatorEmployeeId] of memberIds.entries()) {
        const proposal = memberProposals[index];
        if (proposal?.evaluatorEmployeeId && managerIds.has(proposal.evaluatorEmployeeId)) {
          const reports = reportsByManager.get(proposal.evaluatorEmployeeId) ?? [];
          reports.push({ evaluatorEmployeeId, source: proposal.source });
          reportsByManager.set(proposal.evaluatorEmployeeId, reports);
        }
      }
      for (const evaluateeEmployeeId of managerIds) {
        const reports = reportsByManager.get(evaluateeEmployeeId) ?? [];
        if (reports.length === 0) {
          assignmentPairs.push({
            evaluateeEmployeeId,
            evaluatorEmployeeId: null,
            source: "MANUAL",
            warningCode: "NO_DIRECT_REPORTS",
          });
          skippedNoValidEvaluatorCount += 1;
          continue;
        }
        for (const report of reports) {
          assignmentPairs.push({
            evaluateeEmployeeId,
            evaluatorEmployeeId: report.evaluatorEmployeeId,
            source: report.source,
          });
        }
      }
    }

    if ((payload.employeeIds ?? []).length > 0) {
      const evaluateeIds = await resolveEligibleEmployeeIds(prisma, companyId, {
        employeeIds: payload.employeeIds,
        asOfDate: cycle.startDate,
      });
      for (const evaluateeEmployeeId of evaluateeIds) {
        const context = await buildEmployeeOrgContext(prisma, {
          companyId,
          employeeId: evaluateeEmployeeId,
          asOfDate: cycle.startDate,
        });
        const directReportIds = (context.directReports ?? [])
          .map((report) => report.occupantEmployeeId)
          .filter(
            (employeeId) =>
              employeeId && employeeId !== evaluateeEmployeeId,
          );
        const activeDirectReports = await prisma.employee.findMany({
          where: {
            companyId,
            id: { in: directReportIds },
            employmentStatus: "ACTIVE",
          },
          select: { id: true },
        });
        const evaluatorIds = new Set(
          activeDirectReports.map((employee) => employee.id),
        );
        const reportSources = new Map();
        for (const employeeId of evaluatorIds) {
          reportSources.set(employeeId, "POSITION_MANAGER");
        }

        const positionId = context.position?.positionId;
        if (positionId) {
          const managedDepartments = await prisma.department.findMany({
            where: {
              companyId,
              status: "ACTIVE",
              managerPositionId: positionId,
            },
            select: { id: true },
          });
          if (managedDepartments.length > 0) {
            const memberIds = await resolveEligibleEmployeeIds(
              prisma,
              companyId,
              {
                departmentIds: managedDepartments.map(
                  (department) => department.id,
                ),
                includeDescendants: true,
                asOfDate: cycle.startDate,
              },
            );
            for (const employeeId of memberIds) {
              const proposal = await getTopDownProposal(employeeId);
              if (employeeId !== evaluateeEmployeeId &&
                  proposal?.evaluatorEmployeeId === evaluateeEmployeeId) {
                evaluatorIds.add(employeeId);
                reportSources.set(employeeId, proposal.source);
              }
            }
          }
        }

        if (evaluatorIds.size === 0) {
          skippedNoValidEvaluatorCount += 1;
          assignmentPairs.push({
            evaluateeEmployeeId,
            evaluatorEmployeeId: null,
            source: "MANUAL",
            warningCode: "NO_DIRECT_REPORTS",
          });
        }
        for (const evaluatorEmployeeId of evaluatorIds) {
          assignmentPairs.push({
            evaluateeEmployeeId,
            evaluatorEmployeeId,
            source: reportSources.get(evaluatorEmployeeId) ?? "POSITION_MANAGER",
          });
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
      { ...payload, includeDescendants, asOfDate: cycle.startDate },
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
    if (
      (payload.departmentIds ?? []).length > 0 ||
      (payload.employeeIds ?? []).length === 0
    ) {
      throw createError(
        "برای مشتری خارجی، کارکنان واحد فروش را انتخاب کنید",
        422,
        "SALES_EMPLOYEES_REQUIRED",
      );
    }

    const [evaluateeIds, salesEmployeeIds] = await Promise.all([
      resolveEligibleEmployeeIds(prisma, companyId, {
        employeeIds: payload.employeeIds,
        asOfDate: cycle.startDate,
      }),
      resolveEligibleEmployeeIds(prisma, companyId, {
        departmentIds: [salesDepartment.id],
        asOfDate: cycle.startDate,
      }),
    ]);
    const salesEmployeeIdSet = new Set(salesEmployeeIds);
    if (evaluateeIds.some((id) => !salesEmployeeIdSet.has(id))) {
      throw createError(
        "مشتری خارجی فقط برای کارکنان واحد فروش قابل انتخاب است",
        422,
        "INVALID_SALES_EMPLOYEE",
      );
    }

    assignmentPairs.push(
      ...evaluateeIds.map((evaluateeEmployeeId) => ({
        evaluateeEmployeeId,
        evaluatorEmployeeId: null,
        evaluatorExternalContactId: null,
        source: "MANUAL",
        warningCode: "EXTERNAL_CONTACT_REQUIRED",
      })),
    );
    skippedNoValidEvaluatorCount += evaluateeIds.length;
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
    throw createError("دوره ارزیابی یافت نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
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
  const requestedAssignments = payload.assignments ?? [];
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

    if (relationship === "EXTERNAL_CUSTOMER") {
      if (evaluatorEmployeeId || !externalInput?.displayName || !externalInput?.email) {
        throw createError(
          "برای هر تخصیص مشتری خارجی، نام و ایمیل معتبر لازم است",
          422,
          "EXTERNAL_CONTACT_REQUIRED",
        );
      }
    } else {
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
    }

    const pairKey = relationship === "EXTERNAL_CUSTOMER"
      ? `${evaluateeEmployeeId}:external:${externalInput.email}`
      : `${evaluateeEmployeeId}:${evaluatorEmployeeId}`;
    if (seenPairKeys.has(pairKey)) {
      throw createError("تخصیص تکراری است", 422, "DUPLICATE_ASSIGNMENT");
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
    if ([...evaluateeIds].some((id) => !salesEmployeeIds.has(id))) {
      throw createError(
        "مشتری خارجی فقط برای کارکنان واحد فروش قابل انتخاب است",
        422,
        "INVALID_SALES_EMPLOYEE",
      );
    }
  }

  const proposalCache = new Map();
  const departmentManagerCache = new Map();
  const getTopDownProposal = (evaluateeEmployeeId) => {
    if (!proposalCache.has(evaluateeEmployeeId)) {
      proposalCache.set(
        evaluateeEmployeeId,
        resolveTopDownEvaluatorProposal(prisma, {
          companyId,
          evaluateeEmployeeId,
          asOfDate: cycle.startDate,
          departmentManagerCache,
        }),
      );
    }
    return proposalCache.get(evaluateeEmployeeId);
  };

  for (const item of normalizedPairs) {
    if (!item.evaluatorEmployeeId) {
      continue;
    }

    const evaluatorMustBeDirectReport = relationship === "BOTTOM_UP";
    const evaluatorMustMatchProposal =
      relationship === "TOP_DOWN" && item.source !== "MANUAL";
    if (evaluatorMustBeDirectReport || evaluatorMustMatchProposal) {
      const currentProposal = await getTopDownProposal(
        evaluatorMustBeDirectReport
          ? item.evaluatorEmployeeId
          : item.evaluateeEmployeeId,
      );
      const expectedEvaluatorId = evaluatorMustBeDirectReport
        ? item.evaluateeEmployeeId
        : currentProposal?.evaluatorEmployeeId;
      const actualEvaluatorId = evaluatorMustBeDirectReport
        ? currentProposal?.evaluatorEmployeeId
        : item.evaluatorEmployeeId;
      const sourceChanged =
        item.source !== "MANUAL" &&
        item.source !== currentProposal?.source;
      if (
        !expectedEvaluatorId ||
        actualEvaluatorId !== expectedEvaluatorId ||
        sourceChanged
      ) {
        throw createError(
          "رابطه مدیریتی از زمان پیش‌نمایش تغییر کرده یا معتبر نیست؛ تخصیص‌ها را دوباره بررسی کنید",
          409,
          "REPORTING_RELATIONSHIP_CHANGED",
        );
      }
    }

    if (relationship === "INTERNAL_CUSTOMER") {
      const [evaluateeContext, evaluatorContext] = await Promise.all([
        buildEmployeeOrgContext(prisma, {
          companyId,
          employeeId: item.evaluateeEmployeeId,
          asOfDate: cycle.startDate,
        }),
        buildEmployeeOrgContext(prisma, {
          companyId,
          employeeId: item.evaluatorEmployeeId,
          asOfDate: cycle.startDate,
        }),
      ]);
      const evaluateeDepartmentId =
        evaluateeContext.position?.workDepartmentId ??
        evaluateeContext.position?.departmentId;
      const evaluatorDepartmentId =
        evaluatorContext.position?.workDepartmentId ??
        evaluatorContext.position?.departmentId;
      if (
        !evaluateeDepartmentId ||
        !evaluatorDepartmentId ||
        evaluateeDepartmentId === evaluatorDepartmentId
      ) {
        throw createError(
          "ارزیاب مشتری داخلی باید از واحد سازمانی دیگری باشد",
          422,
          "INVALID_INTERNAL_CUSTOMER",
        );
      }
    }
  }

  const existing = await prisma.evaluationAssignment.findMany({
    where: { companyId, cycleId },
    select: {
      evaluateeEmployeeId: true,
      evaluatorEmployeeId: true,
      evaluatorExternalContact: { select: { email: true } },
    },
  });
  const existingKeys = new Set(
    existing.map((item) =>
      item.evaluatorExternalContact
        ? `${item.evaluateeEmployeeId}:external:${normalizeEmail(item.evaluatorExternalContact.email)}`
        : `${item.evaluateeEmployeeId}:${item.evaluatorEmployeeId}`,
    ),
  );
  let skippedExistingCount = 0;
  const created = await prisma.$transaction(async (tx) => {
    const results = [];
    for (const item of normalizedPairs) {
      const pairKey = item.externalInput
        ? `${item.evaluateeEmployeeId}:external:${item.externalInput.email}`
        : `${item.evaluateeEmployeeId}:${item.evaluatorEmployeeId}`;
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
    throw createError("دوره ارزیابی یافت نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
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
  { companyId, assignmentId, includeFinalFormSnapshot = false },
) => {
  const row = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    include: {
      ...assignmentInclude,
      ...(includeFinalFormSnapshot
        ? { formSnapshots: { where: { kind: "FINAL_EVALUATION" } } }
        : {}),
    },
  });
  if (!row) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  return mapAssignment(row);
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

  if (relationship === "EXTERNAL_CUSTOMER") {
    const salesDept = await prisma.department.findFirst({
      where: { companyId, isSalesUnit: true, status: "ACTIVE" },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    if (!salesDept) {
      throw createError(
        "برای رابطه مشتری برون‌سازمانی باید واحد فروش در شرکت تعریف شود",
        422,
        "NO_SALES_DEPARTMENT",
      );
    }
    const salesEmployeeIds = new Set(
      await resolveEligibleEmployeeIds(prisma, companyId, {
        departmentIds: [salesDept.id],
        includeDescendants: true,
        asOfDate: current.cycle.startDate,
      }),
    );
    if (!salesEmployeeIds.has(current.evaluateeEmployeeId)) {
      throw createError(
        "مشتری خارجی فقط برای کارکنان واحد فروش قابل انتخاب است",
        422,
        "INVALID_SALES_EMPLOYEE",
      );
    }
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

  if (
    (relationship === "EXTERNAL_CUSTOMER" && !evaluatorExternalContactId) ||
    (relationship !== "EXTERNAL_CUSTOMER" && !evaluatorEmployeeId)
  ) {
    throw createError(
      "برای ثبت تخصیص، ارزیاب باید مشخص باشد",
      422,
      "EVALUATOR_REQUIRED",
    );
  }

  if (relationship === "BOTTOM_UP" && evaluatorEmployeeId) {
    const proposal = await resolveTopDownEvaluatorProposal(prisma, {
      companyId,
      evaluateeEmployeeId: evaluatorEmployeeId,
      asOfDate: current.cycle.startDate,
    });
    if (proposal?.evaluatorEmployeeId !== current.evaluateeEmployeeId) {
      throw createError(
        "ارزیاب انتخاب‌شده، گزارش‌دهنده مستقیم این مدیر نیست",
        422,
        "INVALID_REPORTING_RELATIONSHIP",
      );
    }
  }

  if (relationship === "INTERNAL_CUSTOMER" && evaluatorEmployeeId) {
    const [evaluateeContext, evaluatorContext] = await Promise.all([
      buildEmployeeOrgContext(prisma, {
        companyId,
        employeeId: current.evaluateeEmployeeId,
        asOfDate: current.cycle.startDate,
      }),
      buildEmployeeOrgContext(prisma, {
        companyId,
        employeeId: evaluatorEmployeeId,
        asOfDate: current.cycle.startDate,
      }),
    ]);
    const evaluateeDepartmentId =
      evaluateeContext.position?.workDepartmentId ??
      evaluateeContext.position?.departmentId;
    const evaluatorDepartmentId =
      evaluatorContext.position?.workDepartmentId ??
      evaluatorContext.position?.departmentId;
    if (
      !evaluateeDepartmentId ||
      !evaluatorDepartmentId ||
      evaluateeDepartmentId === evaluatorDepartmentId
    ) {
      throw createError(
        "ارزیاب مشتری داخلی باید از واحد سازمانی دیگری باشد",
        422,
        "INVALID_INTERNAL_CUSTOMER",
      );
    }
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