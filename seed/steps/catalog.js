import { logStep, parseDate } from "../lib/helpers.js";

async function upsertDepartment(tx, companyId, item) {
  const existing = await tx.department.findFirst({
    where: { companyId, code: item.code },
  });
  if (existing) {
    return tx.department.update({
      where: { id: existing.id },
      data: { name: item.name, description: item.description, status: "ACTIVE" },
    });
  }
  return tx.department.create({
    data: {
      companyId,
      code: item.code,
      name: item.name,
      description: item.description,
      status: "ACTIVE",
    },
  });
}

async function upsertCategory(tx, companyId, item) {
  const existing = await tx.competencyCategory.findFirst({
    where: { companyId, name: item.name },
  });
  if (existing) {
    return existing;
  }
  return tx.competencyCategory.create({
    data: {
      companyId,
      name: item.name,
      description: item.description,
    },
  });
}

async function upsertCompetency(tx, companyId, categoryId, item) {
  const existing = await tx.competency.findFirst({
    where: { companyId, code: item.code },
    include: { levels: true },
  });

  const competency =
    existing ??
    (await tx.competency.create({
      data: {
        companyId,
        categoryId,
        code: item.code,
        name: item.name,
        description: item.description,
        competencyType: item.competencyType,
        status: "ACTIVE",
      },
      include: { levels: true },
    }));

  if (existing) {
    await tx.competency.update({
      where: { id: competency.id },
      data: {
        categoryId,
        name: item.name,
        description: item.description,
        competencyType: item.competencyType,
        status: "ACTIVE",
      },
    });
  }

  const levels = {};
  for (const levelItem of item.levels) {
    const level = await tx.competencyLevel.upsert({
      where: {
        competencyId_level: {
          competencyId: competency.id,
          level: levelItem.level,
        },
      },
      create: {
        competencyId: competency.id,
        level: levelItem.level,
        title: levelItem.title,
        description: levelItem.description,
      },
      update: {
        title: levelItem.title,
        description: levelItem.description,
      },
    });
    levels[levelItem.level] = level.id;
  }

  return { id: competency.id, levels };
}

async function upsertJob(tx, companyId, item) {
  const existing = await tx.job.findFirst({
    where: { companyId, code: item.code },
  });
  if (existing) {
    return tx.job.update({
      where: { id: existing.id },
      data: {
        title: item.title,
        description: item.description,
        purpose: item.purpose,
        employmentCategory: item.employmentCategory,
        status: "ACTIVE",
      },
    });
  }
  return tx.job.create({
    data: {
      companyId,
      code: item.code,
      title: item.title,
      description: item.description,
      purpose: item.purpose,
      employmentCategory: item.employmentCategory,
      status: "ACTIVE",
    },
  });
}

async function upsertPosition(tx, companyId, departmentId, item) {
  const existing = await tx.position.findFirst({
    where: { companyId, positionCode: item.positionCode },
  });
  if (existing) {
    return tx.position.update({
      where: { id: existing.id },
      data: {
        departmentId,
        title: item.title,
        description: item.description,
        positionType: item.positionType,
        managementLevel: item.managementLevel ?? null,
        capacity: item.capacity,
        status: "ACTIVE",
      },
    });
  }
  return tx.position.create({
    data: {
      companyId,
      departmentId,
      positionCode: item.positionCode,
      title: item.title,
      description: item.description,
      positionType: item.positionType,
      managementLevel: item.managementLevel ?? null,
      capacity: item.capacity ?? 1,
      status: "ACTIVE",
    },
  });
}

export async function seedCatalog(tx, data, ctx) {
  const companyId = ctx.companyId;

  ctx.departments = {};
  for (const department of data.departments) {
    const row = await upsertDepartment(tx, companyId, department);
    ctx.departments[department.code] = row.id;
  }
  logStep(`دپارتمان‌ها: ${Object.keys(ctx.departments).length}`);

  ctx.categories = {};
  for (const category of data.competencyCategories) {
    const row = await upsertCategory(tx, companyId, category);
    ctx.categories[category.key] = row.id;
  }

  ctx.competencies = {};
  for (const competency of data.competencies) {
    const categoryId = ctx.categories[competency.categoryKey];
    ctx.competencies[competency.key] = await upsertCompetency(
      tx,
      companyId,
      categoryId,
      competency,
    );
  }
  logStep(`شایستگی‌ها: ${Object.keys(ctx.competencies).length}`);

  ctx.jobs = {};
  for (const job of data.jobs) {
    const row = await upsertJob(tx, companyId, job);
    ctx.jobs[job.code] = row.id;

    for (const requirement of job.competencyRequirements ?? []) {
      const competency = ctx.competencies[requirement.competencyKey];
      const requiredLevelId = competency.levels[requirement.requiredLevel];
      const existing = await tx.jobCompetency.findFirst({
        where: {
          companyId,
          jobId: row.id,
          competencyId: competency.id,
        },
      });
      if (!existing) {
        await tx.jobCompetency.create({
          data: {
            companyId,
            jobId: row.id,
            competencyId: competency.id,
            requiredLevelId,
            importance: requirement.importance,
            description: "الزام شایستگی برای شغل نمونه",
          },
        });
      }
    }
  }
  logStep(`مشاغل: ${Object.keys(ctx.jobs).length}`);

  ctx.positions = {};
  for (const position of data.positions) {
    const departmentId = ctx.departments[position.departmentCode];
    const row = await upsertPosition(tx, companyId, departmentId, position);
    ctx.positions[position.code] = row.id;

    const jobId = ctx.jobs[position.jobCode];
    const pjr = await tx.positionJobRequirement.findFirst({
      where: { companyId, positionId: row.id, jobId },
    });
    if (!pjr) {
      await tx.positionJobRequirement.create({
        data: {
          companyId,
          positionId: row.id,
          jobId,
          isPrimary: true,
          description: "شغل اصلی مرتبط با پست",
        },
      });
    }

    for (const requirement of position.competencyRequirements ?? []) {
      const competency = ctx.competencies[requirement.competencyKey];
      const requiredLevelId = competency.levels[requirement.requiredLevel];
      const existing = await tx.positionCompetency.findFirst({
        where: {
          companyId,
          positionId: row.id,
          competencyId: competency.id,
        },
      });
      if (!existing) {
        await tx.positionCompetency.create({
          data: {
            companyId,
            positionId: row.id,
            competencyId: competency.id,
            requiredLevelId,
            importance: requirement.importance,
            description: "الزام شایستگی برای پست نمونه",
          },
        });
      }
    }
  }
  logStep(`پست‌ها: ${Object.keys(ctx.positions).length}`);

  for (const item of data.companyCompetencies ?? []) {
    const competency = ctx.competencies[item.competencyKey];
    const expectedLevelId = competency.levels[item.expectedLevel];
    await tx.companyCompetency.upsert({
      where: {
        companyId_competencyId: {
          companyId,
          competencyId: competency.id,
        },
      },
      create: {
        companyId,
        competencyId: competency.id,
        expectedLevelId,
      },
      update: { expectedLevelId },
    });
  }
  if ((data.companyCompetencies ?? []).length > 0) {
    logStep(`شایستگی سطح شرکت: ${data.companyCompetencies.length}`);
  }
}