/**
 * Optional demo seed for Evaluation 360 pilot (run after main seed + company setup).
 *
 * Usage:
 *   set DEMO_COMPANY_ID=<uuid>
 *   set DEMO_ADMIN_USER_ID=<user uuid with company access>
 *   node scripts/seed-evaluation-360-demo.js
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const companyId = process.env.DEMO_COMPANY_ID?.trim();
const adminUserId = process.env.DEMO_ADMIN_USER_ID?.trim();

const relationships = ["BOTTOM_UP", "PEER", "INTERNAL_CUSTOMER"];

const main = async () => {
  if (!companyId || !adminUserId) {
    throw new Error("DEMO_COMPANY_ID and DEMO_ADMIN_USER_ID are required");
  }

  const employees = await prisma.employee.findMany({
    where: { companyId, employmentStatus: "ACTIVE" },
    take: 4,
    select: { id: true, employeeCode: true },
  });
  if (employees.length < 2) {
    throw new Error("Need at least 2 active employees in the company");
  }

  for (const relationship of relationships) {
    const existing = await prisma.evaluationFormTemplate.findFirst({
      where: { companyId, relationship, status: "PUBLISHED" },
    });
    if (existing) {
      continue;
    }

    const template = await prisma.evaluationFormTemplate.create({
      data: {
        companyId,
        relationship,
        title: `قالب دمو ${relationship}`,
        status: "PUBLISHED",
        version: 1,
        publishedAt: new Date(),
        createdById: adminUserId,
        questions: {
          create: [
            {
              companyId,
              sortOrder: 0,
              questionType: "TEXT",
              prompt: "جمع‌بندی عملکرد",
              required: true,
              config: {},
            },
            {
              companyId,
              sortOrder: 1,
              questionType: "RATING_SCALE",
              prompt: "امتیاز کلی",
              required: true,
              config: { min: 1, max: 5 },
            },
          ],
        },
      },
    });
    console.log("Published template", relationship, template.id);
  }

  const start = new Date();
  const initialEnd = new Date(start.getTime() + 14 * 24 * 60 * 60 * 1000);
  const duringEnd = new Date(start.getTime() + 42 * 24 * 60 * 60 * 1000);
  const finalEnd = new Date(start.getTime() + 56 * 24 * 60 * 60 * 1000);

  const cycle = await prisma.evaluationCycle.create({
    data: {
      companyId,
      cycleNumber: 9001,
      name: "دمو ارزیابی ۳۶۰",
      status: "DRAFT",
      startDate: start,
      endDate: finalEnd,
      initialEndsAt: initialEnd,
      duringEndsAt: duringEnd,
      finalEndsAt: finalEnd,
      createdById: adminUserId,
    },
  });

  const evaluatee = employees[0];
  const evaluator = employees[1];

  await prisma.evaluationAssignment.create({
    data: {
      companyId,
      cycleId: cycle.id,
      relationship: "PEER",
      evaluateeEmployeeId: evaluatee.id,
      evaluatorEmployeeId: evaluator.id,
      phases: {
        create: [
          {
            companyId,
            phase: "INITIAL",
            status: "UPCOMING",
            opensAt: start,
            closesAt: initialEnd,
          },
          {
            companyId,
            phase: "DURING",
            status: "UPCOMING",
            opensAt: initialEnd,
            closesAt: duringEnd,
          },
          {
            companyId,
            phase: "FINAL",
            status: "UPCOMING",
            opensAt: duringEnd,
            closesAt: finalEnd,
          },
        ],
      },
    },
  });

  console.log({
    message: "Demo cycle created (DRAFT). Activate via API after readiness check.",
    cycleId: cycle.id,
    evaluateeId: evaluatee.id,
    evaluatorId: evaluator.id,
  });
};

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());