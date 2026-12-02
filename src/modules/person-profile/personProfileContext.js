import { createError } from "../../errors/error.js";

export const getAuthenticatedEmployee = async (prisma, userId) => {
  const employee = await prisma.employee.findFirst({
    where: {
      company: {
        is: {
          isActive: true,
        },
      },
      person: {
        user: {
          id: userId,
        },
      },
    },
    select: {
      id: true,
      companyId: true,
      personId: true,
    },
  });

  if (!employee) {
    throw createError(
      "کاربر فاقد ارتباط معتبر با یک کارمند است",
      404,
      "EMPLOYEE_NOT_FOUND",
    );
  }

  return employee;
};
