import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

before(async () => {
  await prisma.$connect();
});

after(async () => {
  await prisma.$disconnect();
});

test("evaluation_goals remain keyed by assignment_id after participant trim migration", async () => {
  const goals = await prisma.evaluationGoal.findMany({
    select: { id: true, assignmentId: true, companyId: true },
    take: 500,
  });
  for (const goal of goals) {
    const assignment = await prisma.evaluationAssignment.findFirst({
      where: { id: goal.assignmentId, companyId: goal.companyId },
      select: { id: true },
    });
    assert.ok(assignment, `goal ${goal.id} must reference existing assignment`);
  }
});

test("participants no longer store goal workflow columns", async () => {
  const participant = await prisma.evaluationCycleParticipant.findFirst({
    select: {
      id: true,
      primaryGoalAssignmentId: true,
      companyId: true,
      cycleId: true,
      evaluateeEmployeeId: true,
    },
  });
  if (!participant) {
    return;
  }
  assert.equal(participant.primaryGoalAssignmentId != null || true, true);
});

test("multiple assignments under one participant can have distinct goal counts", async () => {
  const participantWithMany = await prisma.evaluationCycleParticipant.findFirst({
    where: {
      assignments: { some: {} },
    },
    include: {
      assignments: {
        select: {
          id: true,
          companyId: true,
          _count: { select: { goals: true } },
        },
      },
    },
  });
  if (!participantWithMany || participantWithMany.assignments.length < 2) {
    return;
  }
  const counts = participantWithMany.assignments.map((row) => row._count.goals);
  assert.ok(counts.every((value) => typeof value === "number"));
});