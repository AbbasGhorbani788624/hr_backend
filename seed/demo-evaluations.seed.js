import {
  cancelEvaluationAssignment,
  createEvaluationAssignment,
} from "../src/modules/evaluations/evaluation-assignment.service.js";

const directionIsEnabled = (cycle, direction) => {
  switch (direction) {
    case "SELF":
      return cycle.allowSelf;
    case "TOP_DOWN":
      return cycle.allowTopDown;
    case "BOTTOM_UP":
      return cycle.allowBottomUp;
    case "PEER":
      return cycle.allowPeer;
    default:
      return false;
  }
};

const assignmentSpecs = [
  {
    direction: "SELF",
    evaluatorUsername: "ratoor.specialist",
    evaluateeUsername: "ratoor.specialist",
  },
  {
    direction: "TOP_DOWN",
    evaluatorUsername: "ratoor.hrlead",
    evaluateeUsername: "ratoor.specialist",
  },
  {
    direction: "BOTTOM_UP",
    evaluatorUsername: "ratoor.specialist",
    evaluateeUsername: "ratoor.hrlead",
  },
  {
    direction: "PEER",
    evaluatorUsername: "ratoor.hrmgr",
    evaluateeUsername: "ratoor.hrlead",
  },
];

export async function seedDemoEvaluationAssignments(
  prisma,
  { companyId, cycle, employees, adminUserId },
) {
  let cancelledInvalidPeerAssignments = 0;
  if (cycle.peerSameDepartmentOnly) {
    const peerAssignments = await prisma.evaluationAssignment.findMany({
      where: { companyId, cycleId: cycle.id, evaluationDirection: "PEER" },
      include: {
        evaluatorPositionAssignment: {
          select: { workDepartmentId: true, position: { select: { departmentId: true } } },
        },
        evaluateePositionAssignment: {
          select: { workDepartmentId: true, position: { select: { departmentId: true } } },
        },
      },
    });
    for (const assignment of peerAssignments) {
      if (
        assignment.evaluatorEmployeeId !== employees["ratoor.recruiter"]?.id ||
        assignment.evaluateeEmployeeId !== employees["ratoor.specialist"]?.id
      ) {
        continue;
      }
      if (assignment.status === "CANCELLED") continue;
      const evaluatorDepartment =
        assignment.evaluatorPositionAssignment?.workDepartmentId ??
        assignment.evaluatorPositionAssignment?.position?.departmentId;
      const evaluateeDepartment =
        assignment.evaluateePositionAssignment?.workDepartmentId ??
        assignment.evaluateePositionAssignment?.position?.departmentId;
      if (evaluatorDepartment && evaluatorDepartment === evaluateeDepartment) continue;

      await cancelEvaluationAssignment(prisma, {
        companyId,
        assignmentId: assignment.id,
        userId: adminUserId,
        reason: "Demo peer assignment does not satisfy the cycle department policy",
      });
      cancelledInvalidPeerAssignments += 1;
    }
  }

  for (const spec of assignmentSpecs) {
    if (!directionIsEnabled(cycle, spec.direction)) continue;

    const evaluator = employees[spec.evaluatorUsername];
    const evaluatee = employees[spec.evaluateeUsername];
    if (!evaluator || !evaluatee) {
      throw new Error(
        `Cannot seed ${spec.direction} evaluation assignment: employee is missing`,
      );
    }

    const [evaluatorPositionAssignment, evaluateePositionAssignment] =
      await Promise.all([
        prisma.employeePositionAssignment.findFirst({
          where: {
            companyId,
            employeeId: evaluator.id,
            isPrimary: true,
            status: "ACTIVE",
            deletedAt: null,
          },
          orderBy: { startDate: "desc" },
        }),
        prisma.employeePositionAssignment.findFirst({
          where: {
            companyId,
            employeeId: evaluatee.id,
            isPrimary: true,
            status: "ACTIVE",
            deletedAt: null,
          },
          orderBy: { startDate: "desc" },
        }),
      ]);

    const existing = await prisma.evaluationAssignment.findFirst({
      where: {
        companyId,
        cycleId: cycle.id,
        evaluatorEmployeeId: evaluator.id,
        evaluateeEmployeeId: evaluatee.id,
        evaluationDirection: spec.direction,
      },
    });
    if (existing) continue;

    await createEvaluationAssignment(prisma, {
      companyId,
      cycleId: cycle.id,
      actorUserId: adminUserId,
      payload: {
        evaluatorEmployeeId: evaluator.id,
        evaluateeEmployeeId: evaluatee.id,
        evaluatorPositionAssignmentId: evaluatorPositionAssignment?.id ?? null,
        evaluateePositionAssignmentId: evaluateePositionAssignment?.id ?? null,
        evaluationDirection: spec.direction,
        weight: 100,
        status: "PENDING",
      },
    });
  }
  return { cancelledInvalidPeerAssignments };
}
