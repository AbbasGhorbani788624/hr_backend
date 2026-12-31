import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcrypt";
import { PERMISSION_CATALOG, SYSTEM_ROLE_CODES } from "../src/modules/rbac/permissions.catalog.js";
import {
  COMPANY_ADMIN_USERNAME,
  DEMO_MARKER,
  date,
  decimal,
  demoEmail,
  fakeNationalCode,
  DEFAULT_DEMO_PASSWORD,
  getDemoPassword,
} from "./demo-utils.js";
import { seedDemoGoalHierarchy } from "./demo-goals.seed.js";
import {
  ensureManagerialRelations,
  ensurePositionJobRequirement,
  seedKeyPositionFacets,
  syncAllDepartmentIntervals,
  syncAllJobIntervals,
  syncAllPositionIntervals,
} from "./demo-structural.seed.js";
import { DEFAULT_DEPARTMENT_ORGANIZATIONAL_LEVELS } from "../src/modules/departments/department-organizational-level.defaults.js";

const prisma = new PrismaClient();

async function ensureSystemRole(tx, code) {
  const role = await tx.role.findFirst({ where: { companyId: null, code } });
  if (role) return role;
  const names = {
    SUPER_ADMIN: ["Super Admin", "Global system administrator"],
    COMPANY_ADMIN: ["Company Admin", "Administrator of a company"],
    EMPLOYEE: ["Employee", "Regular company employee"],
  };
  const [name, description] = names[code];
  return tx.role.create({
    data: { name, code, description, companyId: null, isSystem: true },
  });
}

async function ensurePermissions(tx) {
  const permissions = {};
  for (const entry of PERMISSION_CATALOG) {
    permissions[entry.code] = await tx.permission.upsert({
      where: { code: entry.code },
      create: { code: entry.code, module: entry.module, action: entry.action, description: entry.description },
      update: { module: entry.module, action: entry.action, description: entry.description },
    });
  }
  return permissions;
}

async function ensureCompanyAdminPermissions(tx, role) {
  for (const entry of PERMISSION_CATALOG) {
    if (!entry.assignable) continue;
    await tx.rolePermission.upsert({
      where: { roleId_permissionId_scope: { roleId: role.id, permissionId: (await tx.permission.findUnique({ where: { code: entry.code } })).id, scope: "COMPANY" } },
      create: { roleId: role.id, permissionId: (await tx.permission.findUnique({ where: { code: entry.code } })).id, scope: "COMPANY" },
      update: {},
    });
  }
}

async function seed() {
  if (process.env.SEED_DEMO_ENABLED !== "true") {
    console.log("Demo Seed is disabled");
    return;
  }

  const asOf = date(process.env.SEED_DEMO_AS_OF_DATE || "2026-01-15");
  const structuralFrom = date("2025-01-01");
  const demoPassword = getDemoPassword();
  let goalSeedContext;

  await prisma.$transaction(async (tx) => {
    const superAdminRole = await ensureSystemRole(tx, SYSTEM_ROLE_CODES.SUPER_ADMIN);
    const companyAdminRole = await ensureSystemRole(tx, SYSTEM_ROLE_CODES.COMPANY_ADMIN);
    const employeeRole = await ensureSystemRole(tx, SYSTEM_ROLE_CODES.EMPLOYEE);
    await ensurePermissions(tx);
    await ensureCompanyAdminPermissions(tx, companyAdminRole);

    let company = await tx.company.findFirst({
      where: { name: "شرکت فناوری راتور" },
    });

    if (company) {
      company = await tx.company.update({
        where: { id: company.id },
        data: {
          isActive: true,
          region: "IRAN",
          industry: "فناوری اطلاعات",
          subIndustry: "توسعه نرم‌افزار و خدمات دیجیتال",
          country: "ایران",
          province: "تهران",
          mission: "توسعه راهکارهای دیجیتال قابل اعتماد برای رشد کسب‌وکارها",
          vision: "تبدیل شدن به یکی از شرکت‌های پیشرو فناوری ایران",
          strategicGoals: "افزایش کیفیت نرم‌افزار، رشد بهره‌وری و توسعه سرمایه‌های انسانی",
          kpi: "رضایت مشتری، زمان عرضه قابلیت و شاخص‌های بهره‌وری تیم",
          description: `${DEMO_MARKER} شرکت نمونه برای آزمون یکپارچه ماژول‌های منابع انسانی`,
        },
      });
    } else {
      company = await tx.company.create({
        data: {
          name: "شرکت فناوری راتور",
          isActive: true,
          region: "IRAN",
          industry: "فناوری اطلاعات",
          subIndustry: "توسعه نرم‌افزار و خدمات دیجیتال",
          country: "ایران",
          province: "تهران",
          mission: "توسعه راهکارهای دیجیتال قابل اعتماد برای رشد کسب‌وکارها",
          vision: "تبدیل شدن به یکی از شرکت‌های پیشرو فناوری ایران",
          strategicGoals: "افزایش کیفیت نرم‌افزار، رشد بهره‌وری و توسعه سرمایه‌های انسانی",
          kpi: "رضایت مشتری، زمان عرضه قابلیت و شاخص‌های بهره‌وری تیم",
          description: `${DEMO_MARKER} شرکت نمونه برای آزمون یکپارچه ماژول‌های منابع انسانی`,
        },
      });
    }
    const companyId = company.id;

    const levels = {};
    for (const { code, name, rank } of DEFAULT_DEPARTMENT_ORGANIZATIONAL_LEVELS) {
      levels[code] = await tx.departmentOrganizationalLevel.upsert({
        where: { companyId_code: { companyId, code } },
        create: { companyId, code, name, rank, isActive: true, description: `سطح سازمانی ${name}` },
        update: { name, rank, isActive: true, description: `سطح سازمانی ${name}` },
      });
    }

    const departmentSpecs = [
      ["CEO-OFFICE", "دفتر مدیرعامل", null, "CEO", "دفتر مدیریت ارشد شرکت"],
      ["PEOPLE-VP", "معاونت سرمایه انسانی", "CEO-OFFICE", "VP", "مدیریت نظام‌های منابع انسانی"],
      ["HR-MGMT", "مدیریت منابع انسانی", "PEOPLE-VP", "MANAGEMENT", "مدیریت عملیات و سیاست‌های منابع انسانی"],
      ["RECRUITING", "جذب و استخدام", "HR-MGMT", "SUPERVISION", "جذب استعدادهای مناسب"],
      ["TRAINING", "آموزش و توسعه", "HR-MGMT", "SUPERVISION", "توسعه توانمندی‌های کارکنان"],
      ["COMPENSATION", "جبران خدمات", "HR-MGMT", "SUPERVISION", "طرح‌های حقوق و مزایا"],
      ["PERFORMANCE", "ارزیابی عملکرد", "HR-MGMT", "SUPERVISION", "نظام ارزیابی عملکرد"],
      ["OD-MGMT", "مدیریت توسعه سازمانی", "PEOPLE-VP", "MANAGEMENT", "طراحی و توسعه سازمان"],
      ["ORG-DESIGN", "طراحی سازمان", "OD-MGMT", "SUPERVISION", "ساختارها و شرح پست‌ها"],
      ["COMPETENCY-DEV", "توسعه شایستگی‌ها", "OD-MGMT", "SUPERVISION", "مدل و نقشه شایستگی‌ها"],
      ["FINANCE-VP", "معاونت مالی", "CEO-OFFICE", "VP", "مدیریت مالی و بودجه‌ای شرکت"],
      ["FINANCE-MGMT", "مدیریت مالی", "FINANCE-VP", "MANAGEMENT", "حسابداری، گزارشگری و کنترل مالی"],
      ["ACCOUNTING", "حسابداری", "FINANCE-MGMT", "SUPERVISION", "ثبت، حسابرسی و صورت‌های مالی"],
      ["TREASURY", "خزانه‌داری", "FINANCE-MGMT", "SUPERVISION", "وجه نقد و پرداخت‌ها"],
      ["IT-VP", "معاونت فناوری اطلاعات", "CEO-OFFICE", "VP", "راهبری فناوری و محصولات دیجیتال"],
      ["SOFTWARE-MGMT", "مدیریت توسعه نرم‌افزار", "IT-VP", "MANAGEMENT", "توسعه و نگهداری نرم‌افزارها"],
      ["BACKEND", "توسعه Backend", "SOFTWARE-MGMT", "SUPERVISION", "خدمات و APIهای پلتفرم"],
      ["FRONTEND", "توسعه Frontend", "SOFTWARE-MGMT", "SUPERVISION", "رابط‌های وب کاربر"],
      ["QA", "تضمین کیفیت", "SOFTWARE-MGMT", "SUPERVISION", "کنترل کیفیت و آزمون نرم‌افزار"],
      ["INFRASTRUCTURE", "مدیریت زیرساخت", "IT-VP", "MANAGEMENT", "زیرساخت، شبکه و عملیات فناوری"],
      ["SALES-VP", "معاونت فروش", "CEO-OFFICE", "VP", "توسعه بازار و فروش سازمانی"],
      ["ENTERPRISE-SALES", "فروش سازمانی", "SALES-VP", "MANAGEMENT", "فروش راهکارهای سازمانی"],
      ["MARKETING-VP", "معاونت بازاریابی", "CEO-OFFICE", "VP", "برند، بازار و رشد دیجیتال"],
      ["DIGITAL-MARKETING", "بازاریابی دیجیتال", "MARKETING-VP", "SUPERVISION", "کانال‌های دیجیتال و جذب بازار"],
    ];
    const departments = {};
    for (const [code, name, parentCode, levelCode, description] of departmentSpecs) {
      departments[code] = await tx.department.upsert({
        where: { companyId_code: { companyId, code } },
        create: {
          companyId, code, name, description,
          parentId: parentCode ? departments[parentCode]?.id : null,
          organizationalLevelId: levels[levelCode].id,
          status: "ACTIVE",
        },
        update: {
          name, description,
          parentId: parentCode ? departments[parentCode]?.id : null,
          organizationalLevelId: levels[levelCode].id,
          status: "ACTIVE",
        },
      });
    }

    const jobFamilies = {};
    for (const spec of [
      ["GENERAL", "عمومی"],
      ["PEOPLE", "منابع انسانی"],
      ["FINANCE", "مالی"],
      ["TECH", "فناوری اطلاعات"],
      ["COMMERCIAL", "فروش و بازاریابی"],
    ]) {
      jobFamilies[spec[0]] = await tx.jobFamily.upsert({
        where: { companyId_code: { companyId, code: spec[0] } },
        create: { companyId, code: spec[0], name: spec[1], status: "ACTIVE" },
        update: { name: spec[1], status: "ACTIVE" },
      });
    }
    const jobLevels = {};
    for (const [code, name, rank] of [["L1", "کارشناس", 1], ["L2", "متخصص", 2], ["L3", "مدیر", 3], ["L4", "معاونت/مدیر ارشد", 4]]) {
      jobLevels[code] = await tx.jobLevel.upsert({
        where: { companyId_code: { companyId, code } },
        create: { companyId, code, name, rank },
        update: { name, rank },
      });
    }

    const jobSpecs = [
      ["CEO", "مدیرعامل", "GENERAL", "L4", "رهبری، برنامه‌ریزی و تصمیم‌گیری کلان شرکت", "تعیین مسیر کلان و مدیریت تیم‌های ارشد", 10],
      ["HR-MANAGER", "مدیر منابع انسانی", "PEOPLE", "L3", "مدیریت عملکرد و توسعه سرمایه انسانی", "طراحی و اجرای سیاست‌های منابع انسانی", 8],
      ["HR-LEAD", "سرپرست منابع انسانی", "PEOPLE", "L2", "هدایت تیم عملیات منابع انسانی", "هماهنگی خدمات منابع انسانی", 6],
      ["HR-SPECIALIST", "کارشناس منابع انسانی", "PEOPLE", "L1", "اجرای خدمات منابع انسانی", "پشتیبانی فرایندهای منابع انسانی", 4],
      ["RECRUITER", "کارشناس جذب و استخدام", "PEOPLE", "L1", "جذب نیروی انسانی مناسب", "برنامه‌ریزی و اجرای فرآیند جذب", 3],
      ["TRAINER", "کارشناس آموزش", "PEOPLE", "L1", "توسعه آموزش‌های سازمانی", "طراحی و اجرای برنامه‌های یادگیری", 3],
      ["FINANCE-MANAGER", "مدیر مالی", "FINANCE", "L3", "مدیریت امور مالی و گزارشگری", "حفظ سلامت مالی و کنترل بودجه", 8],
      ["ACCOUNTANT", "کارشناس حسابداری", "FINANCE", "L1", "اجرای امور حسابداری", "ثبت و گزارش عملیات مالی", 3],
      ["CTO", "مدیر فناوری", "TECH", "L4", "هدایت فناوری و معماری سازمانی", "توسعه توانمندی‌های فناوری شرکت", 10],
      ["BACKEND-DEVELOPER", "توسعه‌دهنده Backend", "TECH", "L1", "توسعه سرویس‌های سمت سرور", "پیاده‌سازی API و منطق کسب‌وکار", 3],
      ["SYSTEM-ANALYST", "تحلیلگر سیستم", "TECH", "L2", "تحلیل نیازمندی‌ها و طراحی فرایند", "همکاری با ذی‌نفعان برای شفاف‌سازی نیازها", 4],
      ["FRONTEND-DEVELOPER", "توسعه‌دهنده Frontend", "TECH", "L1", "توسعه رابط‌های کاربری وب", "پیاده‌سازی تجربه کاربری واکنش‌گرا", 3],
      ["QA-SPECIALIST", "کارشناس تضمین کیفیت", "TECH", "L1", "اطمینان از کیفیت نرم‌افزار", "طراحی و اجرای آزمون‌های نرم‌افزار", 3],
      ["SALES-SPECIALIST", "کارشناس فروش", "COMMERCIAL", "L1", "توسعه فروش و روابط مشتریان", "شناسایی نیاز و بستن قراردادهای سازمانی", 3],
      ["MARKETING-SPECIALIST", "کارشناس بازاریابی", "COMMERCIAL", "L1", "توسعه برند و بازار", "اجرای کمپین‌های دیجیتال و محتوایی", 3],
    ];
    const jobs = {};
    for (const [code, title, familyCode, levelCode, purpose, supplementaryDescription, minimumExperience] of jobSpecs) {
      jobs[code] = await tx.job.upsert({
        where: { companyId_code: { companyId, code } },
        create: { companyId, code, title, jobFamilyId: jobFamilies[familyCode].id, jobLevelId: jobLevels[levelCode].id, purpose, supplementaryDescription, minimumExperience, status: "ACTIVE" },
        update: { title, jobFamilyId: jobFamilies[familyCode].id, jobLevelId: jobLevels[levelCode].id, purpose, supplementaryDescription, minimumExperience, status: "ACTIVE" },
      });
    }
    await syncAllJobIntervals(tx, companyId, jobs, structuralFrom);

    const positionSpecs = [
      ["CEO", "مدیرعامل", "CEO-OFFICE", "CEO", "MANAGERIAL", "TOP", "CEO"],
      ["HR-VP", "معاون سرمایه انسانی", "PEOPLE-VP", "HR-MANAGER", "MANAGERIAL", "TOP", null],
      ["HR-MANAGER", "مدیر منابع انسانی", "HR-MGMT", "HR-MANAGER", "MANAGERIAL", "MIDDLE", "HR-MANAGER"],
      ["HR-LEAD", "سرپرست منابع انسانی", "HR-MGMT", "HR-LEAD", "SUPERVISORY", "FIRST_LINE", "HR-LEAD"],
      ["HR-SPECIALIST", "کارشناس منابع انسانی", "HR-MGMT", "HR-SPECIALIST", "EXPERT", "FIRST_LINE", "HR-SPECIALIST"],
      ["RECRUITER", "کارشناس جذب و استخدام", "RECRUITING", "RECRUITER", "EXPERT", "FIRST_LINE", "RECRUITER"],
      ["TRAINER", "کارشناس آموزش", "TRAINING", "TRAINER", "EXPERT", "FIRST_LINE", "TRAINER"],
      ["FINANCE-VP", "معاون مالی", "FINANCE-VP", "FINANCE-MANAGER", "MANAGERIAL", "TOP", null],
      ["FINANCE-MANAGER", "مدیر مالی", "FINANCE-MGMT", "FINANCE-MANAGER", "MANAGERIAL", "MIDDLE", "FINANCE-MANAGER"],
      ["ACCOUNTANT", "کارشناس حسابداری", "ACCOUNTING", "ACCOUNTANT", "EXPERT", "FIRST_LINE", "ACCOUNTANT"],
      ["IT-VP", "معاون فناوری اطلاعات", "IT-VP", "CTO", "MANAGERIAL", "TOP", null],
      ["CTO", "مدیر فناوری", "IT-VP", "CTO", "MANAGERIAL", "TOP", "CTO"],
      ["SOFTWARE-MANAGER", "مدیر توسعه نرم‌افزار", "SOFTWARE-MGMT", "CTO", "MANAGERIAL", "MIDDLE", null],
      ["BACKEND-DEVELOPER", "توسعه‌دهنده Backend", "BACKEND", "BACKEND-DEVELOPER", "EXPERT", "FIRST_LINE", "BACKEND-DEVELOPER"],
      ["SOFTWARE-DEV-SPECIALIST", "کارشناس توسعه نرم‌افزار", "SOFTWARE-MGMT", "BACKEND-DEVELOPER", "EXPERT", "FIRST_LINE", "BACKEND-DEVELOPER"],
      ["SOFTWARE-DEV-SUPERVISOR", "سرپرست توسعه نرم‌افزار", "SOFTWARE-MGMT", "CTO", "SUPERVISORY", "FIRST_LINE", null],
      ["FRONTEND-DEVELOPER", "توسعه‌دهنده Frontend", "FRONTEND", "FRONTEND-DEVELOPER", "EXPERT", "FIRST_LINE", "FRONTEND-DEVELOPER"],
      ["QA-SPECIALIST", "کارشناس تست نرم‌افزار", "QA", "QA-SPECIALIST", "EXPERT", "FIRST_LINE", "QA-SPECIALIST"],
      ["SALES-MANAGER", "مدیر فروش", "ENTERPRISE-SALES", "SALES-SPECIALIST", "MANAGERIAL", "MIDDLE", null],
      ["SALES-SPECIALIST", "کارشناس فروش", "ENTERPRISE-SALES", "SALES-SPECIALIST", "EXPERT", "FIRST_LINE", "SALES-SPECIALIST"],
      ["MARKETING-SPECIALIST", "کارشناس بازاریابی", "DIGITAL-MARKETING", "MARKETING-SPECIALIST", "EXPERT", "FIRST_LINE", "MARKETING-SPECIALIST"],
      ["VACANT-OD-MANAGER", "مدیر توسعه سازمانی", "OD-MGMT", null, "MANAGERIAL", "MIDDLE", null],
    ];
    const positions = {};
    for (const [code, title, deptCode, jobCode, positionType, managementLevel, jobRequirementCode] of positionSpecs) {
      const structuralJobKey = jobRequirementCode || jobCode;
      const linkedJob =
        structuralJobKey && jobs[structuralJobKey] ? jobs[structuralJobKey] : null;
      const purposeText = linkedJob?.purpose ?? null;
      positions[code] = await tx.position.upsert({
        where: { companyId_positionCode: { companyId, positionCode: code } },
        create: {
          companyId, positionCode: code, title,
          departmentId: departments[deptCode].id,
          positionType, managementLevel,
          purpose: purposeText,
          isManagerial: positionType === "MANAGERIAL" || positionType === "SUPERVISORY",
          capacity: 1,
          status: "ACTIVE",
          description: `پست ${title} در واحد ${departments[deptCode].name}`,
        },
        update: {
          title, departmentId: departments[deptCode].id, positionType, managementLevel,
          purpose: purposeText,
          isManagerial: positionType === "MANAGERIAL" || positionType === "SUPERVISORY",
          capacity: 1,
          status: "ACTIVE",
          description: `پست ${title} در واحد ${departments[deptCode].name}`,
        },
      });
    }

    for (const deptCode of ["CEO-OFFICE", "PEOPLE-VP", "HR-MGMT", "FINANCE-MGMT", "IT-VP", "SOFTWARE-MGMT", "SALES-VP", "MARKETING-VP"]) {
      const deptPositionMap = {
        "CEO-OFFICE": "CEO",
        "PEOPLE-VP": "HR-VP",
        "HR-MGMT": "HR-MANAGER",
        "FINANCE-MGMT": "FINANCE-MANAGER",
        "IT-VP": "IT-VP",
        "SOFTWARE-MGMT": "SOFTWARE-MANAGER",
        "SALES-VP": "SALES-MANAGER",
        "MARKETING-VP": null,
      };
      const positionId = deptPositionMap[deptCode] ? positions[deptPositionMap[deptCode]].id : null;
      if (positionId) {
        await tx.department.update({ where: { id: departments[deptCode].id }, data: { managerPositionId: positionId } });
      }
    }
    await syncAllDepartmentIntervals(tx, companyId, departments, structuralFrom);
    await syncAllPositionIntervals(tx, companyId, positions, structuralFrom);

    for (const [code, , , jobCode, , , jobRequirementCode] of positionSpecs) {
      const jobKey = jobRequirementCode || jobCode;
      if (!jobKey || !jobs[jobKey]) {
        continue;
      }
      const requiredExp = jobs[jobKey].minimumExperience ?? null;
      await ensurePositionJobRequirement(tx, {
        companyId,
        positionId: positions[code].id,
        jobId: jobs[jobKey].id,
        validFrom: structuralFrom,
        requiredExperience: requiredExp,
      });
    }
    await seedKeyPositionFacets(tx, companyId, positions, structuralFrom);

    const relations = [
      ["CEO", "HR-VP"], ["CEO", "FINANCE-VP"], ["CEO", "IT-VP"], ["CEO", "SALES-MANAGER"],
      ["HR-VP", "HR-MANAGER"], ["HR-MANAGER", "HR-LEAD"], ["HR-LEAD", "HR-SPECIALIST"],
      ["HR-LEAD", "RECRUITER"], ["HR-LEAD", "TRAINER"], ["HR-VP", "VACANT-OD-MANAGER"],
      ["FINANCE-VP", "FINANCE-MANAGER"], ["FINANCE-MANAGER", "ACCOUNTANT"],
      ["IT-VP", "CTO"], ["CTO", "SOFTWARE-MANAGER"],
      ["SOFTWARE-MANAGER", "SOFTWARE-DEV-SPECIALIST"],
      ["SOFTWARE-MANAGER", "SOFTWARE-DEV-SUPERVISOR"],
      ["SOFTWARE-MANAGER", "BACKEND-DEVELOPER"],
      ["SOFTWARE-MANAGER", "FRONTEND-DEVELOPER"], ["SOFTWARE-MANAGER", "QA-SPECIALIST"],
      ["SALES-MANAGER", "SALES-SPECIALIST"],
    ];
    await ensureManagerialRelations(tx, companyId, positions, relations, structuralFrom);

    const people = [
      [COMPANY_ADMIN_USERNAME, "آلیس", "رحیمی ندا", "مدیر شرکت و مدیرعامل", "CEO", "CEO"],
      ["ratoor.hrmgr", "مهسا", "کرمانی", "مدیر منابع انسانی", "HR-MANAGER", "HR-MANAGER"],
      ["ratoor.hrlead", "نیلوفر", "حسینی", "سرپرست منابع انسانی", "HR-LEAD", "HR-LEAD"],
      ["ratoor.specialist", "پریسا", "احمدی", "کارشناس منابع انسانی", "HR-SPECIALIST", "HR-SPECIALIST"],
      ["ratoor.recruiter", "آرمان", "صادقی", "کارشناس جذب و استخدام", "RECRUITER", "RECRUITER"],
      ["ratoor.training", "سارا", "عبدی", "کارشناس آموزش", "TRAINER", "TRAINER"],
      ["ratoor.finmgr", "کامران", "نوری", "مدیر مالی", "FINANCE-MANAGER", "FINANCE-MANAGER"],
      ["ratoor.accountant", "مریم", "فتاحی", "کارشناس حسابداری", "ACCOUNTANT", "ACCOUNTANT"],
      ["ratoor.cto", "رضا", "مهرآبادی", "مدیر فناوری", "CTO", "CTO"],
      ["ratoor.backend", "علیرضا", "جعفری", "توسعه‌دهنده بک‌اند", "SOFTWARE-DEV-SUPERVISOR", "SYSTEM-ANALYST"],
      ["ratoor.frontend", "نگار", "تهرانی", "توسعه‌دهنده فرانت‌اند", "FRONTEND-DEVELOPER", "FRONTEND-DEVELOPER"],
      ["ratoor.qa", "هومن", "خسروی", "کارشناس تست نرم‌افزار", "QA-SPECIALIST", "QA-SPECIALIST"],
      ["ratoor.sales", "فرزاد", "میرزایی", "کارشناس فروش", "SALES-SPECIALIST", "SALES-SPECIALIST"],
      ["ratoor.marketing", "نیکی", "روشن", "کارشناس بازاریابی", "MARKETING-SPECIALIST", "MARKETING-SPECIALIST"],
    ];
    const employees = {};
    for (let index = 0; index < people.length; index += 1) {
      const [username, firstName, lastName, roleName, positionCode, jobCode] = people[index];
      const nationalCode = fakeNationalCode(index);
      const existingPerson = await tx.person.findUnique({ where: { nationalCode } });
      const person = existingPerson
        ? await tx.person.update({ where: { id: existingPerson.id }, data: { firstName, lastName, fatherName: "نمونه", phone: `0912${String(1000000 + index)}`, description: `اطلاعات آزمایشی ${roleName}` } })
        : await tx.person.create({ data: { firstName, lastName, fatherName: "نمونه", nationalCode, phone: `0912${String(1000000 + index)}`, description: `اطلاعات آزمایشی ${roleName}` } });

      let employee = await tx.employee.findUnique({ where: { personId: person.id } });
      if (employee) {
        employee = await tx.employee.update({
          where: { id: employee.id },
          data: { companyId, employeeCode: `RT-${String(index + 1).padStart(3, "0")}`, employmentType: "PERMANENT", employmentStatus: "ACTIVE", hireDate: date(index < 5 ? "2022-03-01" : "2023-04-15"), workEmail: demoEmail(username), workPhone: person.phone, description: roleName },
        });
      } else {
        employee = await tx.employee.create({
          data: { companyId, personId: person.id, employeeCode: `RT-${String(index + 1).padStart(3, "0")}`, employmentType: "PERMANENT", employmentStatus: "ACTIVE", hireDate: date(index < 5 ? "2022-03-01" : "2023-04-15"), workEmail: demoEmail(username), workPhone: person.phone, description: roleName },
        });
      }
      employees[username] = employee;

      const isCompanyAdmin = username === COMPANY_ADMIN_USERNAME;
      const passwordHash = await bcrypt.hash(demoPassword, 12);
      let user = await tx.user.findUnique({ where: { username } });
      if (user) {
        user = await tx.user.update({ where: { id: user.id }, data: { personId: person.id, email: demoEmail(username), passwordHash, isActive: true } });
      } else {
        user = await tx.user.create({ data: { personId: person.id, username, email: demoEmail(username), passwordHash, isActive: true } });
      }
      const role = isCompanyAdmin ? companyAdminRole : employeeRole;
      const roleAssignment = await tx.userCompanyRole.findFirst({
        where: { userId: user.id, companyId, roleId: role.id },
      });
      if (!roleAssignment) {
        await tx.userCompanyRole.create({
          data: { userId: user.id, companyId, roleId: role.id },
        });
      }

      const workDepartmentId =
        username === "ratoor.backend"
          ? departments["SOFTWARE-MGMT"].id
          : positions[positionCode].departmentId;
      const positionStart =
        username === "ratoor.backend" ? date("2025-09-23") : date("2025-01-01");
      const positionAssignment = await tx.employeePositionAssignment.findFirst({
        where: {
          companyId,
          employeeId: employee.id,
          positionId: positions[positionCode].id,
          deletedAt: null,
        },
      });
      if (positionAssignment) {
        await tx.employeePositionAssignment.update({
          where: { id: positionAssignment.id },
          data: {
            companyId,
            workDepartmentId,
            assignmentType: "PRIMARY",
            isPrimary: true,
            startDate: positionStart,
            endDate: null,
            status: "ACTIVE",
            allocationPercentage: decimal(100),
            deletedAt: null,
          },
        });
      } else {
        await tx.employeePositionAssignment.create({
          data: {
            companyId,
            employeeId: employee.id,
            positionId: positions[positionCode].id,
            workDepartmentId,
            assignmentType: "PRIMARY",
            isPrimary: true,
            startDate: positionStart,
            status: "ACTIVE",
            allocationPercentage: decimal(100),
          },
        });
      }

      const jobStart =
        username === "ratoor.backend" ? date("2025-07-23") : date("2025-01-01");
      const jobAssignment = await tx.employeeJobAssignment.findFirst({
        where: {
          companyId,
          employeeId: employee.id,
          jobId: jobs[jobCode].id,
          endDate: null,
        },
      });
      if (jobAssignment) {
        await tx.employeeJobAssignment.update({
          where: { id: jobAssignment.id },
          data: {
            isPrimary: true,
            proficiencyLevel: index < 5 ? "ADVANCED" : "INTERMEDIATE",
            startDate: jobStart,
            status: "ACTIVE",
            description: `انتساب شغلی ${roleName}`,
          },
        });
      } else {
        await tx.employeeJobAssignment.create({
          data: {
            companyId,
            employeeId: employee.id,
            jobId: jobs[jobCode].id,
            isPrimary: true,
            proficiencyLevel: index < 5 ? "ADVANCED" : "INTERMEDIATE",
            startDate: jobStart,
            status: "ACTIVE",
            description: `انتساب شغلی ${roleName}`,
          },
        });
      }

      await tx.employeeProfile.upsert({
        where: { employeeId: employee.id },
        create: { companyId, employeeId: employee.id },
        update: {},
      });
    }

    const ali = employees["ratoor.backend"];
    const aliEndedPosition = await tx.employeePositionAssignment.findFirst({
    where: {
      companyId,
      employeeId: ali.id,
      positionId: positions["SOFTWARE-DEV-SPECIALIST"].id,
    },
  });
  if (!aliEndedPosition) {
    await tx.employeePositionAssignment.create({
      data: {
        companyId,
        employeeId: ali.id,
        positionId: positions["SOFTWARE-DEV-SPECIALIST"].id,
        workDepartmentId: departments["SOFTWARE-MGMT"].id,
        assignmentType: "PRIMARY",
        isPrimary: false,
        startDate: date("2023-03-21"),
        endDate: date("2025-09-22"),
        status: "ENDED",
        allocationPercentage: decimal(100),
      },
    });
  }

  const aliEndedJob = await tx.employeeJobAssignment.findFirst({
    where: {
      companyId,
      employeeId: ali.id,
      jobId: jobs["BACKEND-DEVELOPER"].id,
    },
  });
  if (!aliEndedJob) {
    await tx.employeeJobAssignment.create({
      data: {
        companyId,
        employeeId: ali.id,
        jobId: jobs["BACKEND-DEVELOPER"].id,
        isPrimary: false,
        proficiencyLevel: "INTERMEDIATE",
        startDate: date("2023-03-21"),
        endDate: date("2025-07-22"),
        status: "INACTIVE",
        description: "سابقهٔ برنامه‌نویسی بک‌اند",
      },
    });
  }

    // Vacant position and ended/future sample assignments remain visible in data.
    const recruiterPosition = await tx.employeePositionAssignment.findFirst({
      where: { companyId, employeeId: employees["ratoor.recruiter"].id, positionId: positions["RECRUITER"].id, isPrimary: true },
    });
    if (recruiterPosition) {
      await tx.employeePositionAssignment.update({
        where: { id: recruiterPosition.id },
        data: { startDate: date("2024-06-01"), endDate: null },
      });
    }

    // Competency catalog.
    const categorySpecs = [
      ["GENERAL", "عمومی"],
      ["HR", "تخصصی منابع انسانی"],
      ["MANAGEMENT", "مدیریتی"],
      ["TECH", "فنی"],
    ];
    const categories = {};
    for (const [code, name] of categorySpecs) {
      categories[code] = await tx.competencyCategory.upsert({
        where: { companyId_name: { companyId, name } },
        create: { companyId, name, description: `دسته شایستگی‌های ${name}` },
        update: { description: `دسته شایستگی‌های ${name}` },
      });
    }

    const competencySpecs = [
      ["RESPONSIBILITY", "GENERAL", "مسئولیت‌پذیری", "GENERAL", "مسئولیت در قبال نتایج"],
      ["COMMUNICATION", "GENERAL", "ارتباط مؤثر", "BEHAVIORAL", "برقراری ارتباط شفاف و حرفه‌ای"],
      ["PROBLEM-SOLVING", "GENERAL", "حل مسئله", "GENERAL", "تحلیل و حل مسئله‌های کاری"],
      ["TEAMWORK", "GENERAL", "کار تیمی", "BEHAVIORAL", "همکاری مؤثر با اعضای تیم"],
      ["RECRUITMENT", "HR", "جذب و استخدام", "SPECIALIZED", "مدیریت چرخه جذب و جذب استعداد"],
      ["COMPETENCY-INTERVIEW", "HR", "مصاحبه شایستگی‌محور", "SPECIALIZED", "ارزیابی رفتار و شایستگی‌ها"],
      ["PERFORMANCE-MGMT", "HR", "مدیریت عملکرد", "SPECIALIZED", "طراحی و اجرای ارزیابی عملکرد"],
      ["HR-ANALYTICS", "HR", "تحلیل منابع انسانی", "SPECIALIZED", "تحلیل داده‌های نیروی کار"],
      ["LEADERSHIP", "MANAGEMENT", "رهبری تیم", "MANAGERIAL", "هدایت و انگیزش تیم"],
      ["DECISION", "MANAGEMENT", "تصمیم‌گیری", "MANAGERIAL", "تصمیم‌گیری مبتنی بر اطلاعات"],
      ["JAVASCRIPT", "TECH", "JavaScript", "SPECIALIZED", "توسعه نرم‌افزار JavaScript"],
      ["TYPESCRIPT", "TECH", "TypeScript", "SPECIALIZED", "توسعه با TypeScript"],
      ["REACT", "TECH", "React", "SPECIALIZED", "ساخت رابط‌های مدرن React"],
      ["NODEJS", "TECH", "Node.js", "SPECIALIZED", "طراحی و توسعه Node.js"],
      ["API-DESIGN", "TECH", "طراحی API", "SPECIALIZED", "طراحی APIهای قابل نگهداری"],
      ["SOFTWARE-TESTING", "TECH", "تست نرم‌افزار", "SPECIALIZED", "آزمون و تضمین کیفیت نرم‌افزار"],
    ];
    const competencies = {};
    for (const [code, categoryCode, name, type, description] of competencySpecs) {
      const competency = await tx.competency.upsert({
        where: { companyId_code: { companyId, code } },
        create: { companyId, code, name, description, categoryId: categories[categoryCode].id, competencyType: type, measurementMethod: "ASSESSMENT", status: "ACTIVE" },
        update: { name, description, categoryId: categories[categoryCode].id, competencyType: type, measurementMethod: "ASSESSMENT", status: "ACTIVE" },
      });
      competencies[code] = competency;
      for (let level = 1; level <= 4; level += 1) {
        await tx.competencyLevel.upsert({
          where: { competencyId_level: { competencyId: competency.id, level } },
          create: { competencyId: competency.id, level, title: `سطح ${level}`, description: `سطح ${level} برای ${name}`, behavioralIndicators: { examples: [`رفتار سطح ${level}`] } },
          update: { title: `سطح ${level}`, description: `سطح ${level} برای ${name}`, behavioralIndicators: { examples: [`رفتار سطح ${level}`] } },
        });
      }
    }

    const level = async (code, number) => tx.competencyLevel.findUnique({ where: { competencyId_level: { competencyId: competencies[code].id, level: number } } });
    const hrTeam = ["ratoor.specialist", "ratoor.recruiter", "ratoor.training"];
    for (const username of hrTeam) {
      const employee = employees[username];
      for (const [code, number] of [["RESPONSIBILITY", 3], ["COMMUNICATION", 3], ["TEAMWORK", 3], ...(username === "ratoor.specialist" ? [["PERFORMANCE-MGMT", 3], ["RECRUITMENT", 3]] : username === "ratoor.recruiter" ? [["RECRUITMENT", 4], ["COMPETENCY-INTERVIEW", 3]] : [["COMMUNICATION", 4], ["TEAMWORK", 4]])]) {
        const competency = competencies[code];
        const currentLevel = await level(code, number);
        const existing = await tx.employeeCompetency.findUnique({ where: { employeeId_competencyId: { employeeId: employee.id, competencyId: competency.id } } });
        if (existing) {
          await tx.employeeCompetency.update({ where: { id: existing.id }, data: { companyId, currentLevelId: currentLevel.id, assessmentDate: date("2026-01-10"), source: "ASSESSMENT", status: "APPROVED" } });
        } else {
          await tx.employeeCompetency.create({ data: { companyId, employeeId: employee.id, competencyId: competency.id, currentLevelId: currentLevel.id, assessmentDate: date("2026-01-10"), source: "ASSESSMENT", status: "APPROVED" } });
        }
      }
    }

    // Company, department, position, job and employee-level expectations.
    for (const code of ["RESPONSIBILITY", "COMMUNICATION", "TEAMWORK"]) {
      const competency = competencies[code];
      const expectedLevel = await level(code, 3);
      const existing = await tx.companyCompetency.findFirst({
        where: { companyId, competencyId: competency.id, profileId: null },
      });
      if (existing) {
        await tx.companyCompetency.update({
          where: { id: existing.id },
          data: { expectedLevelId: expectedLevel.id, source: "ADMIN", status: "ACTIVE", importance: "ESSENTIAL" },
        });
      } else {
        await tx.companyCompetency.create({
          data: { companyId, competencyId: competency.id, expectedLevelId: expectedLevel.id, source: "ADMIN", status: "ACTIVE", importance: "ESSENTIAL", weight: decimal(100 / 3), description: `انتظار سطح 3 در کل شرکت برای ${competency.name}` },
        });
      }
    }

    for (const [code, competencyCode, number] of [["HR-MGMT", "PERFORMANCE-MGMT", 3], ["HR-MGMT", "HR-ANALYTICS", 3], ["SOFTWARE-MGMT", "API-DESIGN", 3]]) {
      const department = departments[code];
      const competency = competencies[competencyCode];
      const expectedLevel = await level(competencyCode, number);
      const existing = await tx.departmentCompetency.findFirst({ where: { companyId, departmentId: department.id, competencyId: competency.id, profileId: null } });
      if (existing) {
        await tx.departmentCompetency.update({ where: { id: existing.id }, data: { expectedLevelId: expectedLevel.id, status: "ACTIVE", importance: "IMPORTANT" } });
      } else {
        await tx.departmentCompetency.create({ data: { companyId, departmentId: department.id, competencyId: competency.id, expectedLevelId: expectedLevel.id, source: "ADMIN", status: "ACTIVE", importance: "IMPORTANT", weight: decimal(50) } });
      }
    }

    for (const [positionCode, competencyCode, number] of [["HR-SPECIALIST", "PERFORMANCE-MGMT", 3], ["HR-SPECIALIST", "RECRUITMENT", 3], ["BACKEND-DEVELOPER", "NODEJS", 3], ["BACKEND-DEVELOPER", "API-DESIGN", 3]]) {
      const competency = competencies[competencyCode];
      const expectedLevel = await level(competencyCode, number);
      const existing = await tx.positionCompetency.findFirst({ where: { companyId, positionId: positions[positionCode].id, competencyId: competency.id, profileId: null } });
      if (existing) {
        await tx.positionCompetency.update({ where: { id: existing.id }, data: { requiredLevelId: expectedLevel.id, status: "ACTIVE", importance: "ESSENTIAL" } });
      } else {
        await tx.positionCompetency.create({ data: { companyId, positionId: positions[positionCode].id, competencyId: competency.id, requiredLevelId: expectedLevel.id, source: "ADMIN", status: "ACTIVE", importance: "ESSENTIAL", weight: decimal(50) } });
      }
    }

    for (const [jobCode, competencyCode, number] of [["HR-SPECIALIST", "PERFORMANCE-MGMT", 3], ["HR-SPECIALIST", "COMMUNICATION", 3], ["BACKEND-DEVELOPER", "NODEJS", 3]]) {
      const competency = competencies[competencyCode];
      const requiredLevel = await level(competencyCode, number);
      const existing = await tx.jobCompetency.findFirst({ where: { companyId, jobId: jobs[jobCode].id, competencyId: competency.id, profileId: null } });
      if (existing) {
        await tx.jobCompetency.update({ where: { id: existing.id }, data: { requiredLevelId: requiredLevel.id, status: "ACTIVE", importance: "IMPORTANT" } });
      } else {
        await tx.jobCompetency.create({ data: { companyId, jobId: jobs[jobCode].id, competencyId: competency.id, requiredLevelId: requiredLevel.id, source: "ADMIN", status: "ACTIVE", importance: "IMPORTANT", weight: decimal(50) } });
      }
    }

    const specialist = employees["ratoor.specialist"];
    const specialistPersonCompetency = competencies["HR-ANALYTICS"];
    const specialistExpected = await level("HR-ANALYTICS", 3);
    const existingPersonCompetency = await tx.personCompetency.findFirst({
      where: { companyId, employeeId: specialist.id, competencyId: specialistPersonCompetency.id, profileId: null },
    });
    if (existingPersonCompetency) {
      await tx.personCompetency.update({
        where: { id: existingPersonCompetency.id },
        data: { expectedLevelId: specialistExpected.id, status: "ACTIVE" },
      });
    } else {
      await tx.personCompetency.create({
        data: { companyId, employeeId: specialist.id, competencyId: specialistPersonCompetency.id, expectedLevelId: specialistExpected.id, source: "ADMIN", status: "ACTIVE" },
      });
    }

    // Profiles for employees: education, experience and training.
    await tx.employeeEducation.deleteMany({ where: { employeeId: specialist.id } });
    await tx.employeeEducation.create({
      data: { employeeId: specialist.id, degree: "BACHELOR", fieldOfStudy: "مدیریت منابع انسانی", institution: "دانشگاه نمونه تهران", country: "ایران", startDate: date("2017-09-23"), endDate: date("2021-06-20"), grade: "16.40", description: "گرایش مدیریت منابع انسانی" },
    });
    await tx.employeeExperience.deleteMany({ where: { employeeId: specialist.id } });
    await tx.employeeExperience.createMany({
      data: [
        { employeeId: specialist.id, experienceType: "EMPLOYMENT", companyName: "شرکت نمونه آینده", jobTitle: "کارشناس منابع انسانی", startDate: date("2021-07-01"), endDate: date("2023-02-28"), responsibilities: "اجرای فرآیندهای استخدام، حضور و غیاب و ارزیابی عملکرد", achievements: "کاهش میانگین زمان جذب در تیم منابع انسانی", isCurrent: false },
        { employeeId: specialist.id, experienceType: "EMPLOYMENT", companyName: "شرکت خدمات دیجیتال مهر", jobTitle: "کارشناس جذب و استخدام", startDate: date("2023-03-01"), endDate: date("2024-12-31"), responsibilities: "مصاحبه ساختاریافته و مدیریت بانک رزومه", achievements: "بهبود کیفیت غربالگری رزومه‌ها", isCurrent: false },
      ],
    });
    await tx.employeeTraining.deleteMany({ where: { employeeId: specialist.id } });
    await tx.employeeTraining.createMany({
      data: [
        { employeeId: specialist.id, title: "مدیریت عملکرد", level: "پیشرفته", duration: 16, certificateType: "INTERNAL", date: date("2024-10-12") },
        { employeeId: specialist.id, title: "مصاحبه ساختاریافته", level: "فوق‌برنامه", duration: 12, certificateType: "INTERNATIONAL", date: date("2024-07-08") },
        { employeeId: specialist.id, title: "مدیریت استعداد", level: "پیشرفته", duration: 20, certificateType: "INTERNAL", date: date("2025-02-17") },
        { employeeId: specialist.id, title: "تحلیل داده‌های منابع انسانی", level: "میانی", duration: 14, certificateType: "INTERNATIONAL", date: date("2025-05-20") },
      ],
    });

    const adminUser = await tx.user.findUnique({ where: { username: COMPANY_ADMIN_USERNAME } });
    if (!adminUser) {
      throw new Error(`Company admin user ${COMPANY_ADMIN_USERNAME} was not created`);
    }
    goalSeedContext = {
      companyId,
      departments,
      departmentSpecs,
      employees,
      people,
      adminUserId: adminUser.id,
      companyCode: process.env.SEED_DEMO_COMPANY_CODE || "demo-ratoor",
    };
  }, { maxWait: 30000, timeout: 120000 });

  const goalSeedResult = await seedDemoGoalHierarchy(prisma, goalSeedContext);
  console.log({
    companyId: goalSeedContext.companyId,
    companyCode: goalSeedContext.companyCode,
    demoUsers: goalSeedContext.people.map(([username]) => username),
    demoPassword: process.env.SEED_DEMO_PASSWORD?.trim() || DEFAULT_DEMO_PASSWORD,
    passwordOverrideEnv: "SEED_DEMO_PASSWORD (optional SEED_DEMO_ADMIN_PASSWORD for admin only)",
    goalSeedResult,
  });
}

seed()
  .catch((error) => {
    console.error("Demo Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
