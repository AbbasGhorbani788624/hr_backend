import { decimal } from "./demo-utils.js";
import {
  syncDepartmentStructureInterval,
  syncJobStructureInterval,
  syncPositionStructureInterval,
} from "../src/modules/org-structure-temporal/structure-intervals.service.js";
import { setPrimaryManagerialParent } from "../src/modules/positions/position-relation.service.js";
import { seedPositionFacetIntervals } from "../src/modules/org-structure-temporal/position-facet-intervals.service.js";
import {
  syncPositionAuthorityInterval,
  syncPositionConditionInterval,
  syncPositionResponsibilityInterval,
} from "../src/modules/org-structure-temporal/position-facet-intervals.service.js";

export async function syncAllDepartmentIntervals(tx, companyId, departments, effectiveFrom) {
  for (const department of Object.values(departments)) {
    const fresh = await tx.department.findUnique({ where: { id: department.id } });
    await syncDepartmentStructureInterval(tx, {
      companyId,
      department: fresh,
      effectiveFrom,
    });
  }
}

export async function syncAllJobIntervals(tx, companyId, jobs, effectiveFrom) {
  for (const job of Object.values(jobs)) {
    const fresh = await tx.job.findUnique({ where: { id: job.id } });
    await syncJobStructureInterval(tx, {
      companyId,
      job: fresh,
      effectiveFrom,
    });
  }
}

export async function syncAllPositionIntervals(tx, companyId, positions, effectiveFrom) {
  for (const position of Object.values(positions)) {
    const fresh = await tx.position.findUnique({ where: { id: position.id } });
    await syncPositionStructureInterval(tx, {
      companyId,
      position: fresh,
      effectiveFrom,
    });
    await seedPositionFacetIntervals(tx, {
      companyId,
      positionId: fresh.id,
      effectiveFrom,
    });
  }
}

export async function ensureManagerialRelations(tx, companyId, positions, relationPairs, effectiveFrom) {
  for (const [parentCode, childCode] of relationPairs) {
    await setPrimaryManagerialParent(tx, {
      companyId,
      parentPositionId: positions[parentCode].id,
      childPositionId: positions[childCode].id,
      effectiveFrom,
    });
  }
}

export async function ensurePositionJobRequirement(
  tx,
  { companyId, positionId, jobId, validFrom, isPrimary = true, requiredExperience = null },
) {
  const vf = validFrom instanceof Date ? validFrom : validFrom;
  const existing = await tx.positionJobRequirement.findFirst({
    where: {
      companyId,
      positionId,
      jobId,
      validFrom: vf,
    },
  });
  if (existing) {
    return existing;
  }

  if (isPrimary) {
    const openPrimaries = await tx.positionJobRequirement.findMany({
      where: {
        companyId,
        positionId,
        isPrimary: true,
        OR: [{ validTo: null }, { validTo: { gte: vf } }],
      },
    });
    for (const row of openPrimaries) {
      await tx.positionJobRequirement.update({
        where: { id: row.id },
        data: { isPrimary: false },
      });
    }
  }

  return tx.positionJobRequirement.create({
    data: {
      companyId,
      positionId,
      jobId,
      isPrimary,
      validFrom: vf,
      validTo: null,
      requiredExperience,
      allocationPercentage: decimal(100),
      description: "پیوند ساختاری پست و شغل (دمو)",
    },
  });
}

async function ensureFacetRow(tx, delegate, positionId, title, createData) {
  const existing = await tx[delegate].findFirst({
    where: { positionId, title },
  });
  if (existing) {
    return existing;
  }
  const data = { positionId, ...createData, title };
  if (delegate !== "positionCondition") {
    data.status = "ACTIVE";
  }
  return tx[delegate].create({ data });
}

/**
 * مسئولیت‌ها، اختیارات و شرایط نمونه برای پست‌های کلیدی + بازهٔ زمانی facet.
 */
export async function seedKeyPositionFacets(tx, companyId, positions, effectiveFrom) {
  const specs = {
    CEO: {
      responsibilities: [
        {
          title: "راهبری استراتژیک شرکت",
          description: "تعیین جهت‌گیری کلان، اولویت‌بندی سرمایه‌گذاری و پایش تحقق اهداف",
          importance: "HIGH",
          expectedResult: "مصوبات هیئت مدیره و برنامه سالانه به‌موقع اجرا شود",
        },
      ],
      authorities: [
        {
          title: "تصمیم‌گیری در محدوده مصوبات هیئت مدیره",
          description: "امضای قراردادها و مصوبات در چارچوب اختیارات تفویض‌شده",
          authorityType: "MANAGERIAL",
        },
      ],
      conditions: [
        {
          title: "هم‌ترازی با چارچوب حقوقی و مقررات کار",
          description: "رعایت سیاست‌های داخلی و الزامات قانونی",
          conditionType: "CERTIFICATE",
        },
      ],
    },
    "HR-MANAGER": {
      responsibilities: [
        {
          title: "طراحی و اجرای سیاست‌های منابع انسانی",
          description: "جذب، آموزش، جبران خدمات و ارزیابی عملکرد",
          importance: "HIGH",
        },
      ],
      authorities: [
        {
          title: "تصویب فرآیندهای منابع انسانی واحد",
          description: "در چارچوب بودجه و سیاست‌های شرکت",
          authorityType: "ADMINISTRATIVE",
        },
      ],
      conditions: [
        {
          title: "محرمانگی اطلاعات پرسنلی",
          description: "رعایت GDPR داخلی و سیاست حفظ حریم خصوصی کارکنان",
          conditionType: "SKILL",
        },
      ],
    },
    "BACKEND-DEVELOPER": {
      responsibilities: [
        {
          title: "توسعه و نگهداری سرویس‌های Backend",
          description: "APIها، یکپارچگی داده و پایداری سرویس",
          importance: "HIGH",
        },
      ],
      authorities: [
        {
          title: "بازبینی فنی تغییرات در محدوده تیم",
          description: "تأیید merge requestهای مرتبط با سرویس‌های تحت مسئولیت",
          authorityType: "TECHNICAL",
        },
      ],
      conditions: [
        {
          title: "رعایت استانداردهای امنیت و کیفیت کد",
          description: "CI سبز، پوشش آزمون و مستندسازی تغییرات",
          conditionType: "EXPERIENCE",
        },
      ],
    },
  };

  for (const [positionCode, bundle] of Object.entries(specs)) {
    const positionId = positions[positionCode]?.id;
    if (!positionId) {
      continue;
    }

    for (const row of bundle.responsibilities ?? []) {
      const created = await ensureFacetRow(tx, "positionResponsibility", positionId, row.title, row);
      await syncPositionResponsibilityInterval(tx, {
        companyId,
        responsibility: created,
        effectiveFrom,
      });
    }
    for (const row of bundle.authorities ?? []) {
      const created = await ensureFacetRow(tx, "positionAuthority", positionId, row.title, row);
      await syncPositionAuthorityInterval(tx, {
        companyId,
        authority: created,
        effectiveFrom,
      });
    }
    for (const row of bundle.conditions ?? []) {
      const created = await ensureFacetRow(tx, "positionCondition", positionId, row.title, row);
      await syncPositionConditionInterval(tx, {
        companyId,
        condition: created,
        effectiveFrom,
      });
    }
  }
}