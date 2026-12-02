import { logStep, parseDate } from "../lib/helpers.js";

const levelId = (ctx, competencyKey, selfLevel) =>
  ctx.competencies[competencyKey].levels[selfLevel];

async function ensureEmployeeProfile(tx, companyId, employeeId) {
  return tx.employeeProfile.upsert({
    where: { employeeId },
    create: { companyId, employeeId },
    update: {},
  });
}

async function ensureSection(
  tx,
  profile,
  employeeId,
  companyId,
  { subject, kind, jobAssignmentId = null, positionAssignmentId = null },
) {
  let section = await tx.profileSection.findFirst({
    where: {
      profileId: profile.id,
      employeeId,
      companyId,
      subject,
      kind,
      jobAssignmentId,
      positionAssignmentId,
    },
  });

  if (!section) {
    section = await tx.profileSection.create({
      data: {
        profileId: profile.id,
        employeeId,
        companyId,
        subject,
        kind,
        jobAssignmentId,
        positionAssignmentId,
      },
    });
  }

  return section;
}

async function ensureAssignmentSections(
  tx,
  profile,
  employeeId,
  companyId,
  jobAssignmentId,
  positionAssignmentId,
) {
  if (jobAssignmentId) {
    for (const kind of ["PERFORMANCE", "COMPETENCY"]) {
      await ensureSection(tx, profile, employeeId, companyId, {
        subject: "JOB",
        kind,
        jobAssignmentId,
      });
    }
  }
  if (positionAssignmentId) {
    for (const kind of ["PERFORMANCE", "COMPETENCY"]) {
      await ensureSection(tx, profile, employeeId, companyId, {
        subject: "POSITION",
        kind,
        positionAssignmentId,
      });
    }
  }
}

async function upsertJobAssignment(tx, companyId, employeeId, jobId, fields) {
  const startDate = parseDate(fields.startDate);
  let row = await tx.employeeJobAssignment.findFirst({
    where: { employeeId, companyId, jobId, startDate },
  });

  const data = {
    companyId,
    employeeId,
    jobId,
    isPrimary: fields.isPrimary ?? false,
    proficiencyLevel: fields.proficiencyLevel ?? null,
    startDate,
    endDate: fields.endDate ? parseDate(fields.endDate) : null,
    status: fields.status ?? "ACTIVE",
    description: fields.description ?? null,
  };

  if (!row) {
    row = await tx.employeeJobAssignment.create({ data });
  } else {
    row = await tx.employeeJobAssignment.update({
      where: { id: row.id },
      data,
    });
  }

  return row;
}

async function upsertPositionAssignment(
  tx,
  companyId,
  employeeId,
  positionId,
  fields,
  { matchByType = false } = {},
) {
  const startDate = parseDate(fields.startDate);
  const where = matchByType
    ? {
        employeeId,
        companyId,
        startDate,
        assignmentType: fields.assignmentType ?? "PRIMARY",
        deletedAt: null,
      }
    : {
        employeeId,
        companyId,
        positionId,
        startDate,
        deletedAt: null,
      };
  let row = await tx.employeePositionAssignment.findFirst({ where });

  if (matchByType) {
    const siblings = await tx.employeePositionAssignment.findMany({
      where: {
        employeeId,
        companyId,
        startDate,
        assignmentType: fields.assignmentType ?? "PRIMARY",
        deletedAt: null,
      },
      orderBy: { createdAt: "asc" },
    });
    if (siblings.length > 1) {
      row = siblings[0];
      for (const extra of siblings.slice(1)) {
        await tx.employeePositionAssignment.update({
          where: { id: extra.id },
          data: {
            deletedAt: new Date(),
            deletionReason: "[DEMO_SEED_V1] dedupe orphan",
            isPrimary: false,
          },
        });
      }
    } else if (siblings.length === 1) {
      row = siblings[0];
    } else if (!row) {
      row = await tx.employeePositionAssignment.findFirst({
        where: {
          employeeId,
          companyId,
          startDate,
          assignmentType: fields.assignmentType ?? "PRIMARY",
        },
        orderBy: { createdAt: "asc" },
      });
    }
  }

  if (!row) {
    row = await tx.employeePositionAssignment.create({
      data: {
        companyId,
        employeeId,
        positionId,
        assignmentType: fields.assignmentType ?? "PRIMARY",
        isPrimary: fields.isPrimary ?? false,
        startDate,
        endDate: fields.endDate ? parseDate(fields.endDate) : null,
        status: fields.status ?? "ACTIVE",
        allocationPercentage: fields.allocationPercentage ?? null,
      },
    });
  } else if (row.status === "CANCELLED") {
    return row;
  } else {
    const updateData = {
      positionId,
      assignmentType: fields.assignmentType ?? "PRIMARY",
      isPrimary: fields.isPrimary ?? false,
      startDate,
      endDate: fields.endDate ? parseDate(fields.endDate) : null,
      status: fields.status ?? row.status,
      allocationPercentage: fields.allocationPercentage ?? null,
      deletedAt: null,
      deletedById: null,
      deletionReason: null,
    };
    row = await tx.employeePositionAssignment.update({
      where: { id: row.id },
      data: updateData,
    });
  }

  return row;
}

function addDaysIso(isoDate, days) {
  const date = parseDate(isoDate);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function ensureAdminFutureCancelAssignment(tx, companyId, ctx, scenario) {
  const employeeId = ctx.adminEmployeeId;
  const positionId = ctx.positions[scenario.positionCode];
  const today = parseDate(new Date().toISOString().slice(0, 10));

  let activeFuture = await tx.employeePositionAssignment.findFirst({
    where: {
      employeeId,
      companyId,
      deletedAt: null,
      status: "ACTIVE",
      startDate: { gt: today },
    },
    orderBy: { startDate: "asc" },
  });

  if (activeFuture) {
    const cancelLog = await tx.auditLog.findFirst({
      where: {
        companyId,
        entityType: "EMPLOYEE_POSITION_ASSIGNMENT",
        entityId: activeFuture.id,
        action: "POSITION_ASSIGNMENT_CANCELLED",
      },
      orderBy: { createdAt: "desc" },
    });
    if (cancelLog) {
      await tx.employeePositionAssignment.update({
        where: { id: activeFuture.id },
        data: {
          status: "CANCELLED",
          cancelledAt: cancelLog.createdAt,
          cancellationReason:
            typeof cancelLog.newValues === "object" &&
            cancelLog.newValues !== null &&
            "reason" in cancelLog.newValues
              ? String(cancelLog.newValues.reason)
              : "[DEMO_SEED_V1] بازگردانی وضعیت لغو پس از ناسازگاری seed",
          isPrimary: false,
        },
      });
      activeFuture = null;
    } else {
      return activeFuture;
    }
  }

  const slotTaken = await tx.employeePositionAssignment.findFirst({
    where: {
      employeeId,
      companyId,
      startDate: parseDate(scenario.startDate),
      assignmentType: scenario.assignmentType,
      deletedAt: null,
    },
  });

  const startDate =
    slotTaken?.status === "CANCELLED"
      ? addDaysIso(scenario.startDate, 120)
      : scenario.startDate;

  return upsertPositionAssignment(tx, companyId, employeeId, positionId, {
    ...scenario,
    startDate,
    status: "ACTIVE",
  });
}

async function seedEducationExperienceTraining(tx, employeeId, samples) {
  for (const education of samples.educations ?? []) {
    const exists = await tx.employeeEducation.findFirst({
      where: {
        employeeId,
        institution: education.institution,
        degree: education.degree,
      },
    });
    if (!exists) {
      await tx.employeeEducation.create({
        data: {
          employeeId,
          degree: education.degree,
          fieldOfStudy: education.fieldOfStudy,
          institution: education.institution,
          startDate: parseDate(education.startDate),
          endDate: parseDate(education.endDate),
          grade: education.grade,
        },
      });
    }
  }

  for (const experience of samples.experiences ?? []) {
    const exists = await tx.employeeExperience.findFirst({
      where: {
        employeeId,
        jobTitle: experience.jobTitle,
        companyName: experience.companyName,
      },
    });
    if (!exists) {
      await tx.employeeExperience.create({
        data: {
          employeeId,
          experienceType: experience.experienceType,
          companyName: experience.companyName,
          jobTitle: experience.jobTitle,
          startDate: parseDate(experience.startDate),
          endDate: parseDate(experience.endDate),
          isCurrent: experience.isCurrent ?? false,
        },
      });
    }
  }

  for (const training of samples.trainings ?? []) {
    const exists = await tx.employeeTraining.findFirst({
      where: { employeeId, title: training.title },
    });
    if (!exists) {
      await tx.employeeTraining.create({
        data: {
          employeeId,
          title: training.title,
          level: training.level,
          duration: training.duration,
          certificateType: training.certificateType,
          date: parseDate(training.date),
        },
      });
    }
  }
}

async function seedPersonPerformanceAndCompetency(
  tx,
  { companyId, employeeId, profile, samples, ctx },
) {
  const performanceSection = await ensureSection(tx, profile, employeeId, companyId, {
    subject: "PERSON",
    kind: "PERFORMANCE",
  });

  if (samples.performanceSectionDescription) {
    await tx.profileSection.update({
      where: { id: performanceSection.id },
      data: { description: samples.performanceSectionDescription },
    });
  }

  for (const performance of samples.performances ?? []) {
    const exists = await tx.profilePerformanceEntry.findFirst({
      where: { sectionId: performanceSection.id, title: performance.title },
    });
    if (!exists) {
      await tx.profilePerformanceEntry.create({
        data: {
          companyId,
          employeeId,
          sectionId: performanceSection.id,
          title: performance.title,
          description: performance.description,
          expectedResult: performance.expectedResult,
          actualResult: performance.actualResult,
          selfScore: performance.selfScore,
          periodStart: parseDate(performance.periodStart),
          periodEnd: parseDate(performance.periodEnd),
        },
      });
    }
  }

  const competencySection = await ensureSection(tx, profile, employeeId, companyId, {
    subject: "PERSON",
    kind: "COMPETENCY",
  });

  if (samples.competencySectionDescription) {
    await tx.profileSection.update({
      where: { id: competencySection.id },
      data: { description: samples.competencySectionDescription },
    });
  }

  for (const item of samples.personCompetencies ?? []) {
    const competencyId = ctx.competencies[item.competencyKey].id;
    const selfLevelId = levelId(ctx, item.competencyKey, item.selfLevel);
    const exists = await tx.profileCompetencyEntry.findFirst({
      where: { sectionId: competencySection.id, competencyId },
    });
    if (!exists) {
      await tx.profileCompetencyEntry.create({
        data: {
          companyId,
          employeeId,
          sectionId: competencySection.id,
          competencyId,
          selfLevelId,
          evidence: item.evidence,
          source: "SELF_DECLARED",
        },
      });
    }
  }
}

async function seedScopedProfile(
  tx,
  {
    companyId,
    employeeId,
    profile,
    ctx,
    subject,
    jobAssignmentId,
    positionAssignmentId,
    bundle,
  },
) {
  if (!bundle) return;

  const perfSection = await ensureSection(tx, profile, employeeId, companyId, {
    subject,
    kind: "PERFORMANCE",
    jobAssignmentId,
    positionAssignmentId,
  });

  if (bundle.performanceDescription) {
    await tx.profileSection.update({
      where: { id: perfSection.id },
      data: { description: bundle.performanceDescription },
    });
  }

  for (const performance of bundle.performances ?? []) {
    const exists = await tx.profilePerformanceEntry.findFirst({
      where: { sectionId: perfSection.id, title: performance.title },
    });
    if (!exists) {
      await tx.profilePerformanceEntry.create({
        data: {
          companyId,
          employeeId,
          sectionId: perfSection.id,
          title: performance.title,
          description: performance.description,
          expectedResult: performance.expectedResult,
          actualResult: performance.actualResult,
          selfScore: performance.selfScore,
          periodStart: parseDate(performance.periodStart),
          periodEnd: parseDate(performance.periodEnd),
        },
      });
    }
  }

  const compSection = await ensureSection(tx, profile, employeeId, companyId, {
    subject,
    kind: "COMPETENCY",
    jobAssignmentId,
    positionAssignmentId,
  });

  if (bundle.competencyDescription) {
    await tx.profileSection.update({
      where: { id: compSection.id },
      data: { description: bundle.competencyDescription },
    });
  }

  for (const item of bundle.competencies ?? []) {
    const competencyId = ctx.competencies[item.competencyKey].id;
    const selfLevelId = levelId(ctx, item.competencyKey, item.selfLevel);
    const exists = await tx.profileCompetencyEntry.findFirst({
      where: { sectionId: compSection.id, competencyId },
    });
    if (!exists) {
      await tx.profileCompetencyEntry.create({
        data: {
          companyId,
          employeeId,
          sectionId: compSection.id,
          competencyId,
          selfLevelId,
          evidence: item.evidence,
          source: "SELF_DECLARED",
        },
      });
    }
  }
}

function resolveEmployeeId(ctx, employeeKey) {
  if (employeeKey === "admin") return ctx.adminEmployeeId;
  return ctx.employees[employeeKey]?.employeeId;
}

async function seedPersonBundle(tx, data, ctx, employeeKey, employeeId) {
  const samples = data.personSamples?.[employeeKey];
  if (!samples) return;

  const profile = await ensureEmployeeProfile(tx, ctx.companyId, employeeId);
  await seedEducationExperienceTraining(tx, employeeId, samples);
  await seedPersonPerformanceAndCompetency(tx, {
    companyId: ctx.companyId,
    employeeId,
    profile,
    samples,
    ctx,
  });
  return profile;
}

export async function seedProfiles(tx, data, ctx) {
  const companyId = ctx.companyId;
  ctx.seedAssignments = {};

  for (const account of data.accounts.employees) {
    const key = account.key;
    const record = ctx.employees[key];
    const { employeeId } = record;
    const jobId = ctx.jobs[account.jobCode];
    const positionId = ctx.positions[account.positionCode];

    let jobAssign = await tx.employeeJobAssignment.findFirst({
      where: {
        employeeId,
        companyId,
        jobId,
        isPrimary: true,
        status: "ACTIVE",
      },
    });
    if (!jobAssign) {
      jobAssign = await upsertJobAssignment(tx, companyId, employeeId, jobId, {
        isPrimary: true,
        proficiencyLevel: account.proficiencyLevel ?? null,
        startDate: account.hireDate,
        status: "ACTIVE",
        description: "انتساب شغلی اصلی (دمو)",
      });
    } else {
      jobAssign = await tx.employeeJobAssignment.update({
        where: { id: jobAssign.id },
        data: {
          proficiencyLevel: account.proficiencyLevel ?? null,
          startDate: parseDate(account.hireDate),
          description: "انتساب شغلی اصلی (دمو)",
        },
      });
    }

    let posAssign = await tx.employeePositionAssignment.findFirst({
      where: {
        employeeId,
        companyId,
        positionId,
        isPrimary: true,
        deletedAt: null,
        status: "ACTIVE",
      },
    });
    if (!posAssign) {
      posAssign = await upsertPositionAssignment(
        tx,
        companyId,
        employeeId,
        positionId,
        {
          assignmentType: "PRIMARY",
          isPrimary: account.isPrimaryPosition ?? true,
          startDate: account.hireDate,
          status: "ACTIVE",
          allocationPercentage: 100,
        },
      );
    } else {
      posAssign = await tx.employeePositionAssignment.update({
        where: { id: posAssign.id },
        data: {
          assignmentType: "PRIMARY",
          startDate: parseDate(account.hireDate),
          allocationPercentage: 100,
        },
      });
    }

    ctx.seedAssignments[`${key}-primary-job`] = jobAssign.id;
    ctx.seedAssignments[`${key}-primary-position`] = posAssign.id;

    record.jobAssignmentId = jobAssign.id;
    record.positionAssignmentId = posAssign.id;

    const profile = await seedPersonBundle(tx, data, ctx, key, employeeId);

    await ensureAssignmentSections(
      tx,
      profile,
      employeeId,
      companyId,
      jobAssign.id,
      posAssign.id,
    );

    const samples = data.personSamples[key];
    await seedScopedProfile(tx, {
      companyId,
      employeeId,
      profile,
      ctx,
      subject: "JOB",
      jobAssignmentId: jobAssign.id,
      positionAssignmentId: null,
      bundle: samples?.jobProfile,
    });
    await seedScopedProfile(tx, {
      companyId,
      employeeId,
      profile,
      ctx,
      subject: "POSITION",
      jobAssignmentId: null,
      positionAssignmentId: posAssign.id,
      bundle: samples?.positionProfile,
    });
  }

  await seedPersonBundle(tx, data, ctx, "admin", ctx.adminEmployeeId);

  for (const scenario of data.jobAssignmentScenarios ?? []) {
    const employeeId = resolveEmployeeId(ctx, scenario.employeeKey);
    const jobId = ctx.jobs[scenario.jobCode];
    const assignment = await upsertJobAssignment(tx, companyId, employeeId, jobId, scenario);
    ctx.seedAssignments[scenario.seedKey] = assignment.id;

    const profile = await ensureEmployeeProfile(tx, companyId, employeeId);
    await ensureAssignmentSections(tx, profile, employeeId, companyId, assignment.id, null);
    await seedScopedProfile(tx, {
      companyId,
      employeeId,
      profile,
      ctx,
      subject: "JOB",
      jobAssignmentId: assignment.id,
      positionAssignmentId: null,
      bundle: scenario.jobProfile,
    });
  }

  for (const scenario of data.positionAssignmentScenarios ?? []) {
    const employeeId = resolveEmployeeId(ctx, scenario.employeeKey);
    const positionId = ctx.positions[scenario.positionCode];
    const assignment =
      scenario.seedKey === "admin-future-cancel"
        ? await ensureAdminFutureCancelAssignment(tx, companyId, ctx, scenario)
        : await upsertPositionAssignment(
            tx,
            companyId,
            employeeId,
            positionId,
            scenario,
            { matchByType: true },
          );
    ctx.seedAssignments[scenario.seedKey] = assignment.id;

    const profile = await ensureEmployeeProfile(tx, companyId, employeeId);
    await ensureAssignmentSections(tx, profile, employeeId, companyId, null, assignment.id);
    await seedScopedProfile(tx, {
      companyId,
      employeeId,
      profile,
      ctx,
      subject: "POSITION",
      jobAssignmentId: null,
      positionAssignmentId: assignment.id,
      bundle: scenario.positionProfile,
    });
  }

  logStep(
    `پروفایل‌ها و سناریوها: ${Object.keys(ctx.seedAssignments).length} انتساب نمونه`,
  );
}