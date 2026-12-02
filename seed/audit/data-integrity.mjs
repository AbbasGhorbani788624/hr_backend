import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const MARKER = "DEMO_SEED_V1";
const prisma = new PrismaClient();

const issues = [];

const fail = (code, message) => issues.push({ code, message });

async function main() {
  const company = await prisma.company.findFirst({
    where: { description: { contains: MARKER } },
  });
  if (!company) {
    fail("NO_DEMO_COMPANY", "شرکت دمو یافت نشد");
    console.log(JSON.stringify({ ok: false, issues }, null, 2));
    return;
  }

  const counts = {
    employees: await prisma.employee.count({ where: { companyId: company.id } }),
    departments: await prisma.department.count({ where: { companyId: company.id } }),
    jobs: await prisma.job.count({ where: { companyId: company.id } }),
    positions: await prisma.position.count({ where: { companyId: company.id } }),
    competencies: await prisma.competency.count({ where: { companyId: company.id } }),
    companyCompetencies: await prisma.companyCompetency.count({
      where: { companyId: company.id },
    }),
    jobAssignments: await prisma.employeeJobAssignment.count({
      where: { companyId: company.id },
    }),
    positionAssignments: await prisma.employeePositionAssignment.count({
      where: { companyId: company.id, deletedAt: null },
    }),
    profileSections: await prisma.profileSection.count({
      where: { companyId: company.id },
    }),
  };

  const employees = await prisma.employee.findMany({
    where: { companyId: company.id },
    include: { person: { include: { user: true } } },
  });

  for (const employee of employees) {
    if (employee.companyId !== company.id) {
      fail("EMP_COMPANY", `کارمند ${employee.id} companyId ناسازگار`);
    }
    const primaryJobs = await prisma.employeeJobAssignment.count({
      where: { employeeId: employee.id, companyId: company.id, isPrimary: true, status: "ACTIVE" },
    });
    if (primaryJobs > 1) {
      fail("MULTI_PRIMARY_JOB", `کارمند ${employee.employeeCode} بیش از یک شغل primary ACTIVE`);
    }
  }

  const sections = await prisma.profileSection.findMany({
    where: { companyId: company.id },
    include: {
      performanceEntries: { select: { id: true } },
      competencyEntries: { select: { id: true, competencyId: true, selfLevelId: true } },
    },
  });

  for (const section of sections) {
    if (section.subject === "PERSON") {
      if (section.jobAssignmentId != null || section.positionAssignmentId != null) {
        fail("PERSON_SECTION_FK", `بخش PERSON ${section.id} assignment نادرست`);
      }
    }
    if (section.subject === "JOB") {
      if (section.jobAssignmentId == null || section.positionAssignmentId != null) {
        fail("JOB_SECTION_FK", `بخش JOB ${section.id} assignment نادرست`);
      }
    }
    if (section.subject === "POSITION") {
      if (section.positionAssignmentId == null || section.jobAssignmentId != null) {
        fail("POSITION_SECTION_FK", `بخش POSITION ${section.id} assignment نادرست`);
      }
    }
    for (const entry of section.competencyEntries) {
      const level = await prisma.competencyLevel.findUnique({
        where: { id: entry.selfLevelId },
        select: { competencyId: true, level: true },
      });
      if (!level || level.competencyId !== entry.competencyId) {
        fail("COMP_LEVEL_MISMATCH", `selfLevel با competencyId در entry ${entry.id}`);
      }
    }
  }

  const jobComps = await prisma.jobCompetency.findMany({
    where: { companyId: company.id },
    include: { requiredLevel: true, competency: true },
  });
  for (const jc of jobComps) {
    if (jc.requiredLevel.competencyId !== jc.competencyId) {
      fail("JOB_COMP_LEVEL", `JobCompetency ${jc.id}`);
    }
  }

  const posComps = await prisma.positionCompetency.findMany({
    where: { companyId: company.id },
    include: { requiredLevel: true },
  });
  for (const pc of posComps) {
    if (pc.requiredLevel.competencyId !== pc.competencyId) {
      fail("POS_COMP_LEVEL", `PositionCompetency ${pc.id}`);
    }
  }

  const assignments = await prisma.employeePositionAssignment.findMany({
    where: { companyId: company.id, deletedAt: null },
    select: {
      id: true,
      status: true,
      startDate: true,
      endDate: true,
      employee: { select: { employeeCode: true } },
    },
  });

  for (const a of assignments) {
    if (a.endDate && a.startDate > a.endDate) {
      fail("POS_DATE_ORDER", `انتساب ${a.id} تاریخ معکوس`);
    }
    if (a.status === "ENDED" && !a.endDate) {
      fail("ENDED_NO_END", `انتساب ENDED بدون endDate: ${a.id}`);
    }
  }

  const futureAdmin = assignments.find(
    (a) =>
      a.status === "ACTIVE" &&
      a.startDate > new Date() &&
      a.employee?.employeeCode === "EMP-ADMIN",
  );

  console.log(
    JSON.stringify(
      {
        ok: issues.length === 0,
        companyId: company.id,
        counts,
        usernames: employees
          .map((e) => e.person?.user?.username)
          .filter(Boolean),
        futureAdminAssignmentId: futureAdmin?.id ?? null,
        issueCount: issues.length,
        issues,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());