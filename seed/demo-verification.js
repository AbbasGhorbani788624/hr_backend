import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { DEMO_MARKER } from "./demo-utils.js";

const prisma = new PrismaClient();

const failures = [];
function check(condition, message, details) {
  if (!condition) failures.push(details ? `${message}: ${JSON.stringify(details)}` : message);
}

async function verify() {
  const company = await prisma.company.findFirst({
    where: { name: "شرکت فناوری راتور" },
  });
  check(Boolean(company), "Demo company was not found");
  if (!company) throw new VerificationError(failures);

  const companyId = company.id;
  check(company.description?.includes(DEMO_MARKER), "Demo company marker is missing");

  const [
    departments,
    positions,
    jobs,
    employees,
    positionAssignments,
    jobAssignments,
    competencies,
    personCompetencies,
    goals,
    cycles,
    evaluationAssignments,
    activeEvaluationAssignments,
    evaluationFiles,
    evaluationItems,
    goalDefinitions,
    goalAlignments,
  ] = await Promise.all([
    prisma.department.count({ where: { companyId } }),
    prisma.position.count({ where: { companyId } }),
    prisma.job.count({ where: { companyId } }),
    prisma.employee.count({ where: { companyId } }),
    prisma.employeePositionAssignment.count({ where: { companyId, deletedAt: null } }),
    prisma.employeeJobAssignment.count({ where: { companyId } }),
    prisma.competency.count({ where: { companyId } }),
    prisma.personCompetency.count({ where: { companyId } }),
    prisma.performanceGoal.count({ where: { companyId } }),
    prisma.evaluationCycle.count({ where: { companyId } }),
    prisma.evaluationAssignment.count({ where: { companyId } }),
    prisma.evaluationAssignment.count({
      where: { companyId, status: { not: "CANCELLED" } },
    }),
    prisma.performanceEvaluation.count({ where: { companyId } }),
    prisma.performanceEvaluationItem.count({ where: { companyId } }),
    prisma.performanceGoalDefinition.count({ where: { companyId } }),
    prisma.goalAlignment.count({ where: { companyId } }),
  ]);

  check(departments >= 20, "Department count is too low", { departments });
  check(positions >= 20, "Position count is too low", { positions });
  check(jobs >= 10, "Job count is too low", { jobs });
  check(employees >= 15, "Employee count is too low", { employees });
  check(positionAssignments >= 15, "Position assignment count is too low", { positionAssignments });
  check(jobAssignments >= 15, "Job assignment count is too low", { jobAssignments });
  check(competencies >= 15, "Competency count is too low", { competencies });
  check(personCompetencies >= 1, "Person-level competency expectation is missing");
  check(goals >= 2, "Performance goals are missing", { goals });
  check(cycles >= 1, "Evaluation cycle is missing", { cycles });
  check(goalDefinitions >= departments + employees, "Goal definitions are incomplete", {
    goalDefinitions,
    departments,
    employees,
  });
  check(goalAlignments >= departments + employees, "Goal alignments are incomplete", {
    goalAlignments,
    departments,
    employees,
  });

  const specialistUser = await prisma.user.findUnique({
    where: { username: "ratoor.specialist" },
    include: { person: { include: { employee: true } } },
  });
  check(Boolean(specialistUser?.person?.employee), "ratoor.specialist employee is missing");
  if (specialistUser?.person?.employee) {
    const specialist = specialistUser.person.employee;
    check(specialist.companyId === companyId, "ratoor.specialist belongs to a different tenant");

    const [primaryAssignment, jobAssignment, education, trainings, profile] = await Promise.all([
      prisma.employeePositionAssignment.findFirst({
        where: { companyId, employeeId: specialist.id, isPrimary: true, status: "ACTIVE", deletedAt: null },
        include: { position: true },
      }),
      prisma.employeeJobAssignment.findFirst({
        where: { companyId, employeeId: specialist.id, isPrimary: true, status: "ACTIVE" },
        include: { job: true },
      }),
      prisma.employeeEducation.count({ where: { employeeId: specialist.id } }),
      prisma.employeeTraining.count({ where: { employeeId: specialist.id } }),
      prisma.employeeProfile.findUnique({ where: { employeeId: specialist.id } }),
    ]);

    check(Boolean(primaryAssignment?.position), "Specialist primary position assignment is missing");
    check(primaryAssignment?.position?.positionCode === "HR-SPECIALIST", "Specialist is not on HR-SPECIALIST", primaryAssignment?.position?.positionCode);
    check(Boolean(jobAssignment?.job), "Specialist primary job assignment is missing");
    check(jobAssignment?.job?.code === "HR-SPECIALIST", "Specialist job is not HR-SPECIALIST", jobAssignment?.job?.code);
    check(education >= 1, "Specialist education is missing");
    check(trainings >= 1, "Specialist training is missing");
    check(Boolean(profile), "Specialist employee profile is missing");
  }

  const vacant = await prisma.position.findFirst({
    where: { companyId, positionCode: "VACANT-OD-MANAGER" },
  });
  if (vacant) {
    const holderCount = await prisma.employeePositionAssignment.count({
      where: { companyId, positionId: vacant.id, isPrimary: true, status: "ACTIVE", deletedAt: null },
    });
    check(holderCount === 0, "Vacant position unexpectedly has a primary holder", { holderCount });
  } else {
    failures.push("Vacant position is missing");
  }

  const crossTenantAssignments = await prisma.employeePositionAssignment.count({
    where: {
      companyId,
      OR: [
        { employee: { companyId: { not: companyId } } },
        { position: { companyId: { not: companyId } } },
        { workDepartment: { companyId: { not: companyId } } },
      ],
    },
  });
  check(crossTenantAssignments === 0, "Cross-tenant position assignments detected", { crossTenantAssignments });

  const demoCycles = await prisma.evaluationCycle.findMany({
    where: { companyId, name: "ارزیابی عملکرد نیمه‌اول 1405" },
    include: {
      assignments: {
        include: {
          evaluator: { select: { companyId: true } },
          evaluatee: { select: { companyId: true } },
          evaluatorPositionAssignment: {
            select: {
              companyId: true,
              employeeId: true,
              workDepartmentId: true,
              position: { select: { departmentId: true, managementLevel: true } },
            },
          },
          evaluateePositionAssignment: {
            select: {
              companyId: true,
              employeeId: true,
              workDepartmentId: true,
              position: { select: { departmentId: true, managementLevel: true } },
            },
          },
        },
      },
    },
  });
  const supportedDirections = new Set();
  let invalidEvaluationAssignments = 0;
  for (const cycle of demoCycles) {
    const allowedDirections = new Set([
      ...(cycle.allowSelf ? ["SELF"] : []),
      ...(cycle.allowTopDown ? ["TOP_DOWN"] : []),
      ...(cycle.allowBottomUp ? ["BOTTOM_UP"] : []),
      ...(cycle.allowPeer ? ["PEER"] : []),
    ]);
    for (const assignment of cycle.assignments) {
      const tenantSafe =
        assignment.companyId === companyId &&
        assignment.evaluator.companyId === companyId &&
        assignment.evaluatee.companyId === companyId &&
        (!assignment.evaluatorPositionAssignment ||
          (assignment.evaluatorPositionAssignment.companyId === companyId &&
            assignment.evaluatorPositionAssignment.employeeId === assignment.evaluatorEmployeeId)) &&
        (!assignment.evaluateePositionAssignment ||
          (assignment.evaluateePositionAssignment.companyId === companyId &&
            assignment.evaluateePositionAssignment.employeeId === assignment.evaluateeEmployeeId));
      if (assignment.status !== "CANCELLED") {
        supportedDirections.add(assignment.evaluationDirection);
      }
      let policySafe = true;
      if (
        assignment.status !== "CANCELLED" &&
        assignment.evaluationDirection === "PEER" &&
        cycle.peerSameDepartmentOnly
      ) {
        const evaluatorDepartment =
          assignment.evaluatorPositionAssignment?.workDepartmentId ??
          assignment.evaluatorPositionAssignment?.position?.departmentId;
        const evaluateeDepartment =
          assignment.evaluateePositionAssignment?.workDepartmentId ??
          assignment.evaluateePositionAssignment?.position?.departmentId;
        policySafe =
          Boolean(evaluatorDepartment) &&
          evaluatorDepartment === evaluateeDepartment;
      }
      if (
        assignment.status !== "CANCELLED" &&
        assignment.evaluationDirection === "PEER" &&
        cycle.peerSameLevelOnly
      ) {
        const evaluatorLevel =
          assignment.evaluatorPositionAssignment?.position?.managementLevel;
        const evaluateeLevel =
          assignment.evaluateePositionAssignment?.position?.managementLevel;
        policySafe =
          policySafe &&
          Boolean(evaluatorLevel) &&
          evaluatorLevel === evaluateeLevel;
      }
      if (
        !tenantSafe ||
        (assignment.status !== "CANCELLED" &&
          (!allowedDirections.has(assignment.evaluationDirection) ||
            !policySafe))
      ) {
        invalidEvaluationAssignments += 1;
      }
    }
    check(
      [...allowedDirections].every((direction) => supportedDirections.has(direction)),
      "A supported evaluation direction has no demo assignment",
      { allowedDirections: [...allowedDirections], assignedDirections: [...supportedDirections] },
    );
  }
  check(invalidEvaluationAssignments === 0, "Invalid or cross-tenant evaluation assignments detected", {
    invalidEvaluationAssignments,
  });

  const definitions = await prisma.performanceGoalDefinition.findMany({
    where: { companyId },
    include: {
      profile: {
        select: {
          companyId: true,
          scope: true,
          employeeId: true,
          departmentId: true,
        },
      },
    },
  });
  const alignments = await prisma.goalAlignment.findMany({
    where: { companyId },
    include: {
      fromDefinition: {
        select: { companyId: true, status: true, profile: { select: { companyId: true, scope: true } } },
      },
      toDefinition: {
        select: { companyId: true, status: true, profile: { select: { companyId: true, scope: true } } },
      },
    },
  });
  const byId = new Map(definitions.map((definition) => [definition.id, definition]));
  const parentsByChild = new Map();
  let invalidGoalAlignments = 0;
  for (const alignment of alignments) {
    const from = byId.get(alignment.fromDefinitionId);
    const to = byId.get(alignment.toDefinitionId);
    if (
      !from ||
      !to ||
      alignment.companyId !== companyId ||
      from.companyId !== companyId ||
      to.companyId !== companyId ||
      from.profile.companyId !== companyId ||
      to.profile.companyId !== companyId
    ) {
      invalidGoalAlignments += 1;
    }
    const parents = parentsByChild.get(alignment.toDefinitionId) ?? [];
    parents.push(alignment.fromDefinitionId);
    parentsByChild.set(alignment.toDefinitionId, parents);
  }
  check(invalidGoalAlignments === 0, "Cross-tenant or invalid goal alignments detected", {
    invalidGoalAlignments,
  });

  const companyGoalIds = new Set(
    definitions
      .filter((definition) => definition.profile.scope === "COMPANY" && definition.status === "ACTIVE")
      .map((definition) => definition.id),
  );
  const reachableCompanyGoal = (definitionId) => {
    const visited = new Set();
    const stack = [definitionId];
    while (stack.length) {
      const current = stack.pop();
      if (companyGoalIds.has(current)) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      stack.push(...(parentsByChild.get(current) ?? []));
    }
    return false;
  };
  const linkedEmployeeDefinitions = definitions.filter(
    (definition) =>
      definition.profile.scope === "EMPLOYEE" &&
      definition.status === "ACTIVE" &&
      parentsByChild.has(definition.id),
  );
  const untraceableEmployeeDefinitions = linkedEmployeeDefinitions.filter(
    (definition) => !reachableCompanyGoal(definition.id),
  );
  check(
    linkedEmployeeDefinitions.length > 0 && untraceableEmployeeDefinitions.length === 0,
    "Employee goal alignment chain does not reach an active company goal",
    {
      linkedEmployeeDefinitions: linkedEmployeeDefinitions.length,
      untraceableEmployeeDefinitions: untraceableEmployeeDefinitions.length,
    },
  );
  const missingDepartmentGoals = definitions.filter(
    (definition) =>
      definition.profile.scope === "DEPARTMENT" &&
      definition.status === "ACTIVE" &&
      !parentsByChild.has(definition.id),
  );
  check(missingDepartmentGoals.length === 0, "Department goals are missing an upstream alignment", {
    missingDepartmentGoals: missingDepartmentGoals.length,
  });

  const [demoEmployeeIds, demoDepartmentIds] = await Promise.all([
    prisma.employee.findMany({ where: { companyId }, select: { id: true } }),
    prisma.department.findMany({ where: { companyId }, select: { id: true } }),
  ]);
  const employeeGoalOwnerIds = new Set(
    definitions
      .filter(
        (definition) =>
          definition.profile.scope === "EMPLOYEE" &&
          definition.profile.employeeId &&
          definition.status === "ACTIVE" &&
          (parentsByChild.get(definition.id) ?? []).some(
            (parentId) => byId.get(parentId)?.profile.scope === "DEPARTMENT",
          ) &&
          reachableCompanyGoal(definition.id),
      )
      .map((definition) => definition.profile.employeeId),
  );
  const departmentGoalOwnerIds = new Set(
    definitions
      .filter(
        (definition) =>
          definition.profile.scope === "DEPARTMENT" &&
          definition.profile.departmentId &&
          definition.status === "ACTIVE" &&
          reachableCompanyGoal(definition.id),
      )
      .map((definition) => definition.profile.departmentId),
  );
  const employeesWithoutTraceableGoal = demoEmployeeIds
    .filter((employee) => !employeeGoalOwnerIds.has(employee.id))
    .map((employee) => employee.id);
  const departmentsWithoutTraceableGoal = demoDepartmentIds
    .filter((department) => !departmentGoalOwnerIds.has(department.id))
    .map((department) => department.id);
  check(
    employeesWithoutTraceableGoal.length === 0,
    "Some demo employees have no individual-to-company goal chain",
    { count: employeesWithoutTraceableGoal.length },
  );
  check(
    departmentsWithoutTraceableGoal.length === 0,
    "Some demo departments have no department-to-company goal chain",
    { count: departmentsWithoutTraceableGoal.length },
  );

  const relations = await prisma.positionRelation.count({
    where: { companyId, relationType: "MANAGERIAL", status: "ACTIVE" },
  });
  check(relations >= 15, "Managerial position relations are incomplete", { relations });

  const profiles = await prisma.employeeProfile.count({ where: { companyId } });
  check(profiles >= 15, "Employee profiles are incomplete", { profiles });

  const counts = {
    companies: 1,
    departments,
    positions,
    jobs,
    employees,
    positionAssignments,
    jobAssignments,
    profiles,
    competencies,
    personCompetencies,
    goals,
    evaluations: cycles,
    evaluationAssignments,
    activeEvaluationAssignments,
    evaluationFiles,
    evaluationItems,
    goalDefinitions,
    goalAlignments,
    evaluationResponsesWorkflowAvailable: false,
  };

  if (failures.length) {
    throw new VerificationError(failures, counts);
  }

  console.log(
    evaluationFiles > 0 && evaluationItems > 0
      ? "Demo verification passed"
      : "Demo seed verified with known limitation: evaluation response/result workflow is unavailable",
  );
  console.log(counts);
}

class VerificationError extends Error {
  constructor(failures, counts) {
    super("Demo verification failed");
    this.failures = failures;
    this.counts = counts;
  }
}

verify()
  .catch((error) => {
    console.error(error.message);
    if (error.failures) {
      for (const failure of error.failures) console.error(`- ${failure}`);
    }
    if (error.counts) console.log(error.counts);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
