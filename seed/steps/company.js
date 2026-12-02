import {
  assignCompanyRole,
  ensureSystemRole,
  hashPassword,
  logStep,
  parseDate,
  upsertUserAccount,
} from "../lib/helpers.js";

export async function seedCompany(tx, data, ctx) {
  const marker = data.marker;
  let company = await tx.company.findFirst({
    where: { description: { contains: marker } },
  });

  if (company) {
    company = await tx.company.update({
      where: { id: company.id },
      data: {
        name: data.company.name,
        region: data.company.region,
        industry: data.company.industry,
        subIndustry: data.company.subIndustry,
        mission: data.company.mission,
        vision: data.company.vision,
        strategicGoals: data.company.strategicGoals,
        kpi: data.company.kpi,
        description: data.company.description,
      },
    });
    logStep(`شرکت نمونه به‌روزرسانی شد: ${company.name}`);
  } else {
    company = await tx.company.create({ data: data.company });
    logStep(`شرکت نمونه ایجاد شد: ${company.name}`);
  }

  ctx.companyId = company.id;

  const adminRole = await ensureSystemRole(tx, "COMPANY_ADMIN");
  const passwordHash = await hashPassword(data.accounts.defaultPassword);
  const admin = data.accounts.admin;

  const adminUser = await upsertUserAccount(tx, {
    username: admin.username,
    email: admin.email,
    passwordHash,
    firstName: admin.firstName,
    lastName: admin.lastName,
    phone: admin.phone,
    fatherName: admin.fatherName,
    nationalCode: admin.nationalCode,
    birthDate: admin.birthDate,
  });

  let adminEmployee = await tx.employee.findFirst({
    where: { personId: adminUser.personId },
  });

  if (!adminEmployee) {
    adminEmployee = await tx.employee.create({
      data: {
        companyId: company.id,
        personId: adminUser.personId,
        employeeCode: "EMP-ADMIN",
        employmentType: "PERMANENT",
        employmentStatus: "ACTIVE",
        hireDate: parseDate("2020-01-01"),
      },
    });
  } else if (adminEmployee.companyId !== company.id) {
    throw new Error(
      "کاربر demo.admin به شرکت دیگری متصل است؛ تداخل داده واقعی.",
    );
  }

  await assignCompanyRole(tx, {
    userId: adminUser.id,
    companyId: company.id,
    roleId: adminRole.id,
  });

  ctx.adminUserId = adminUser.id;
  ctx.adminEmployeeId = adminEmployee.id;
}