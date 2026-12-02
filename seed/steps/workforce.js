import {
  assignCompanyRole,
  ensureSystemRole,
  hashPassword,
  logStep,
  parseDate,
  upsertUserAccount,
} from "../lib/helpers.js";

export async function seedWorkforce(tx, data, ctx) {
  const companyId = ctx.companyId;
  const employeeRole = await ensureSystemRole(tx, "EMPLOYEE");
  const passwordHash = await hashPassword(data.accounts.defaultPassword);

  ctx.employees = {};

  for (const account of data.accounts.employees) {
    const user = await upsertUserAccount(tx, {
      username: account.username,
      email: account.email,
      passwordHash,
      firstName: account.firstName,
      lastName: account.lastName,
      phone: account.phone,
      fatherName: account.fatherName,
      nationalCode: account.nationalCode,
    });

    let employee = await tx.employee.findFirst({
      where: { personId: user.personId },
    });

    if (!employee) {
      employee = await tx.employee.create({
        data: {
          companyId,
          personId: user.personId,
          employeeCode: account.employeeCode,
          employmentType: account.employmentType,
          employmentStatus: "ACTIVE",
          hireDate: parseDate(account.hireDate),
        },
      });
    } else if (employee.companyId !== companyId) {
      throw new Error(
        `کاربر ${account.username} به شرکت دیگری متصل است.`,
      );
    } else {
      employee = await tx.employee.update({
        where: { id: employee.id },
        data: {
          employeeCode: account.employeeCode,
          employmentType: account.employmentType,
          employmentStatus: "ACTIVE",
          hireDate: parseDate(account.hireDate),
        },
      });
    }

    await assignCompanyRole(tx, {
      userId: user.id,
      companyId,
      roleId: employeeRole.id,
    });

    ctx.employees[account.key] = {
      userId: user.id,
      employeeId: employee.id,
      account,
    };
  }

  logStep(`کارمندان نمونه: ${Object.keys(ctx.employees).length}`);
}