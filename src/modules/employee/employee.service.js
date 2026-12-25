import { createError } from "../../errors/error.js";
import { hashPassword } from "../../utils/auth.js";
import { formatDate, parseDate } from "../../utils/dates.js";
import { hasOwn } from "../../utils/object.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { assertOrganizationPermission } from "../rbac/organization.authorization.js";
import { getPagination, getPaginationMeta } from "../../utils/pagination.js";
import {
  normalizeEmail,
  normalizeNullableText,
  normalizeText,
} from "../../utils/text.js";
import { allocateCompanyCode } from "../../services/company-code-sequence.service.js";
import { assertValidWorkDepartment } from "../departments/department.validation.js";
import {
  demoteOverlappingPrimaryJobAssignments,
  demoteOverlappingPrimaryPositionAssignments,
} from "../employee-assignments/assignment-primary.js";
import { validateJobAssignmentDateRange } from "../employee-assignments/job-assignment.rules.js";
import { validatePositionAssignmentDateRange } from "../employee-assignments/position-assignment.rules.js";
import { buildOrgContextMapForEmployees } from "../org-structure/employee-org-context.service.js";
import {
  assertCanDeactivateUser,
  mapLastSuperAdminConflict,
  revokeUserSessions,
} from "../shared/user-account-security.js";

const employeeAccountSelect = {
  id: true,
  employeeCode: true,
  employmentStatus: true,
  createdAt: true,
  person: {
    select: {
      firstName: true,
      lastName: true,
      phone: true,
      user: {
        select: {
          id: true,
          username: true,
          email: true,
          isActive: true,
          lastLoginAt: true,
        },
      },
    },
  },
};

const employeeDetailSelect = {
  id: true,
  companyId: true,
  employeeCode: true,
  employmentType: true,
  employmentStatus: true,
  hireDate: true,
  terminationDate: true,
  contractStartDate: true,
  contractEndDate: true,
  workEmail: true,
  workPhone: true,
  description: true,
  createdAt: true,
  person: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      fatherName: true,
      nationalCode: true,
      birthDate: true,
      phone: true,
      description: true,
      user: {
        select: {
          id: true,
          username: true,
          email: true,
          isActive: true,
          lastLoginAt: true,
        },
      },
    },
  },
};

const recordEmployeeAccountFailure = async (
  fastify,
  { companyId, actorId, userId, ipAddress, error },
) => {
  try {
    await fastify.prisma.auditLog.create({
      data: {
        companyId,
        userId: actorId,
        action: "EMPLOYEE_ACCOUNT_DEACTIVATION_FAILED",
        entityType: "USER",
        entityId: userId ?? null,
        outcome: "FAILURE",
        errorCode: error.code ?? "OPERATION_FAILED",
        ipAddress,
      },
    });
  } catch (auditError) {
    fastify.log.error(
      { err: auditError, companyId, userId: userId ?? null },
      "Failed to write employee account-deactivation failure audit log",
    );
  }
};

const mapEmployeeDetail = (row) => ({
  id: row.id,
  companyId: row.companyId,
  employeeCode: row.employeeCode,
  employmentType: row.employmentType,
  employmentStatus: row.employmentStatus,
  hireDate: formatDate(row.hireDate),
  terminationDate: formatDate(row.terminationDate),
  contractStartDate: formatDate(row.contractStartDate),
  contractEndDate: formatDate(row.contractEndDate),
  workEmail: row.workEmail,
  workPhone: row.workPhone,
  description: row.description,
  createdAt: row.createdAt,
  person: {
    id: row.person.id,
    firstName: row.person.firstName,
    lastName: row.person.lastName,
    fatherName: row.person.fatherName,
    nationalCode: row.person.nationalCode,
    birthDate: formatDate(row.person.birthDate),
    phone: row.person.phone,
    description: row.person.description,
    user: row.person.user,
  },
});

const employeeSearchWhere = (companyId, search) => {
  const normalizedSearch = typeof search === "string" ? search.trim() : "";
  const where = { companyId };

  if (normalizedSearch) {
    where.OR = [
      { employeeCode: { contains: normalizedSearch, mode: "insensitive" } },
      {
        person: {
          is: {
            OR: [
              { firstName: { contains: normalizedSearch, mode: "insensitive" } },
              { lastName: { contains: normalizedSearch, mode: "insensitive" } },
              { phone: { contains: normalizedSearch, mode: "insensitive" } },
              {
                user: {
                  is: {
                    OR: [
                      {
                        username: {
                          contains: normalizedSearch,
                          mode: "insensitive",
                        },
                      },
                      {
                        email: {
                          contains: normalizedSearch,
                          mode: "insensitive",
                        },
                      },
                    ],
                  },
                },
              },
            ],
          },
        },
      },
    ];
  }

  return where;
};

const findCompanyEmployeeAccount = async (
  tx,
  companyId,
  employeeId,
) => {
  const employee = await tx.employee.findFirst({
    where: { id: employeeId, companyId },
    select: {
      id: true,
      person: {
        select: {
          user: {
            select: {
              id: true,
              username: true,
              email: true,
            },
          },
        },
      },
    },
  });

  if (!employee?.person.user) {
    throw createError(
      "کاربر در شرکت شما پیدا نشد",
      404,
      "COMPANY_EMPLOYEE_NOT_FOUND",
    );
  }

  return { employee, user: employee.person.user };
};

const mapCredentialUpdateError = (error) => {
  if (error?.code === "P2002") {
    throw createError(
      "این نام کاربری قبلاً استفاده شده است",
      409,
      "USERNAME_ALREADY_EXISTS",
    );
  }

  if (error?.code === "P2025") {
    throw createError(
      "کاربر در شرکت شما پیدا نشد",
      404,
      "COMPANY_EMPLOYEE_NOT_FOUND",
    );
  }

  throw error;
};

export const getCompanyEmployees = async (
  fastify,
  userId,
  companyId,
  query,
) => {
  await assertOrganizationPermission(
    fastify.prisma,
    userId,
    companyId,
    PERMISSIONS.EMPLOYEES_READ,
  );
  const { page, limit, skip } = getPagination(query);
  const where = employeeSearchWhere(companyId, query.search);

  if (query.employmentStatus) {
    where.employmentStatus = query.employmentStatus;
  }

  const workDepartmentIds = [
    ...new Set(
      [query.workDepartmentId, ...(query.workDepartmentIds ?? [])].filter(
        Boolean,
      ),
    ),
  ];

  if (workDepartmentIds.length > 0) {
    where.AND = [
      ...(where.AND ?? []),
      {
        positionAssignments: {
          some: {
            companyId,
            status: "ACTIVE",
            deletedAt: null,
            isPrimary: true,
            OR: [
              { workDepartmentId: { in: workDepartmentIds } },
              {
                workDepartmentId: null,
                position: { departmentId: { in: workDepartmentIds } },
              },
            ],
          },
        },
      },
    ];
  }

  if (query.positionId) {
    where.AND = [
      ...(where.AND ?? []),
      {
        positionAssignments: {
          some: {
            companyId,
            positionId: query.positionId,
            status: "ACTIVE",
            deletedAt: null,
            isPrimary: true,
          },
        },
      },
    ];
  }

  if (query.jobId) {
    where.AND = [
      ...(where.AND ?? []),
      {
        jobAssignments: {
          some: {
            companyId,
            jobId: query.jobId,
            status: "ACTIVE",
            isPrimary: true,
          },
        },
      },
    ];
  }

  const [employees, total] = await Promise.all([
    fastify.prisma.employee.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip,
      take: limit,
      select: employeeAccountSelect,
    }),
    fastify.prisma.employee.count({ where }),
  ]);

  const includeOrgContext =
    query.includeOrgContext === true || query.includeOrgContext === "true";

  let orgContextMap = new Map();
  if (includeOrgContext && employees.length > 0) {
    orgContextMap = await buildOrgContextMapForEmployees(fastify.prisma, {
      companyId,
      employeeIds: employees.map((e) => e.id),
    });
  }

  return {
    data: employees.map((employee) => ({
      id: employee.id,
      employeeCode: employee.employeeCode,
      employmentStatus: employee.employmentStatus,
      createdAt: employee.createdAt,
      person: {
        firstName: employee.person.firstName,
        lastName: employee.person.lastName,
        phone: employee.person.phone,
      },
      user: employee.person.user,
      ...(includeOrgContext
        ? { orgContext: orgContextMap.get(employee.id) ?? null }
        : {}),
    })),
    pagination: getPaginationMeta(total, page, limit),
  };
};

export const updateCompanyEmployeeUsername = async (
  fastify,
  actorId,
  companyId,
  employeeId,
  usernameInput,
  ipAddress,
) => {
  const username = normalizeText(usernameInput);
  if (!/^[A-Za-z0-9._-]{3,100}$/.test(username)) {
    throw createError(
      "نام کاربری باید ۳ تا ۱۰۰ نویسه و شامل حروف انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد",
      400,
      "INVALID_USERNAME",
    );
  }

  try {
    return await fastify.prisma.$transaction(async (tx) => {
      await assertOrganizationPermission(
        tx,
        actorId,
        companyId,
        PERMISSIONS.EMPLOYEES_WRITE,
      );
      const { employee, user } = await findCompanyEmployeeAccount(
        tx,
        companyId,
        employeeId,
      );
      const updated = await tx.user.update({
        where: { id: user.id },
        data: { username },
        select: { id: true, username: true, email: true },
      });

      await tx.auditLog.create({
        data: {
          companyId,
          userId: actorId,
          action: "EMPLOYEE_USERNAME_UPDATED",
          entityType: "USER",
          entityId: user.id,
          oldValues: { username: user.username },
          newValues: { username: updated.username, employeeId: employee.id },
          ipAddress,
        },
      });

      return updated;
    });
  } catch (error) {
    mapCredentialUpdateError(error);
  }
};

export const updateCompanyEmployeePassword = async (
  fastify,
  actorId,
  companyId,
  employeeId,
  password,
  ipAddress,
) => {
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw createError(
      "گذرواژه نباید بیشتر از ۷۲ بایت باشد",
      400,
      "PASSWORD_TOO_LONG",
    );
  }

  await assertOrganizationPermission(
    fastify.prisma,
    actorId,
    companyId,
    PERMISSIONS.EMPLOYEES_WRITE,
  );
  const { user } = await findCompanyEmployeeAccount(
    fastify.prisma,
    companyId,
    employeeId,
  );
  const passwordHash = await hashPassword(password);

  try {
    await fastify.prisma.$transaction(async (tx) => {
      await assertOrganizationPermission(
        tx,
        actorId,
        companyId,
        PERMISSIONS.EMPLOYEES_WRITE,
      );
      const { employee: verifiedEmployee, user: verifiedUser } =
        await findCompanyEmployeeAccount(tx, companyId, employeeId);

      if (verifiedUser.id !== user.id) {
        throw createError(
          "حساب کاربر در این شرکت تغییر کرده است",
          409,
          "COMPANY_EMPLOYEE_CHANGED",
        );
      }

      await tx.user.update({
        where: { id: verifiedUser.id },
        data: { passwordHash },
      });
      await tx.userSession.updateMany({
        where: { userId: verifiedUser.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          companyId,
          userId: actorId,
          action: "EMPLOYEE_PASSWORD_UPDATED",
          entityType: "USER",
          entityId: verifiedUser.id,
          newValues: { employeeId: verifiedEmployee.id },
          ipAddress,
        },
      });
    });
  } catch (error) {
    mapCredentialUpdateError(error);
  }

  return { id: user.id, username: user.username, email: user.email };
};

export const getCompanyEmployeeById = async (
  fastify,
  userId,
  companyId,
  employeeId,
) => {
  await assertOrganizationPermission(
    fastify.prisma,
    userId,
    companyId,
    PERMISSIONS.EMPLOYEES_READ,
  );

  const employee = await fastify.prisma.employee.findFirst({
    where: { id: employeeId, companyId },
    select: employeeDetailSelect,
  });

  if (!employee?.person.user) {
    throw createError(
      "کاربر در شرکت شما پیدا نشد",
      404,
      "COMPANY_EMPLOYEE_NOT_FOUND",
    );
  }

  return mapEmployeeDetail(employee);
};

export const updateCompanyEmployee = async (
  fastify,
  {
    actorId,
    companyId,
    employeeId,
    person: personInput = {},
    employee: employeeInput = {},
    user: userInput = {},
    ipAddress,
  },
) => {
  if (
    !Object.keys(personInput).length &&
    !Object.keys(employeeInput).length &&
    !Object.keys(userInput).length
  ) {
    throw createError("هیچ فیلدی برای به‌روزرسانی ارسال نشده است", 400, "EMPTY_UPDATE");
  }

  let targetUserId;
  try {
    return await fastify.prisma.$transaction(async (tx) => {
      await assertOrganizationPermission(
        tx,
        actorId,
        companyId,
        PERMISSIONS.EMPLOYEES_WRITE,
      );

      const current = await tx.employee.findFirst({
        where: { id: employeeId, companyId },
        select: employeeDetailSelect,
      });

      if (!current?.person.user) {
        throw createError(
          "کاربر در شرکت شما پیدا نشد",
          404,
          "COMPANY_EMPLOYEE_NOT_FOUND",
        );
      }
      targetUserId = current.person.user.id;

      const personData = {};
      if (hasOwn(personInput, "firstName")) {
        personData.firstName = normalizeText(personInput.firstName);
      }
      if (hasOwn(personInput, "lastName")) {
        personData.lastName = normalizeText(personInput.lastName);
      }
      if (hasOwn(personInput, "fatherName")) {
        personData.fatherName = normalizeNullableText(personInput.fatherName);
      }
      if (hasOwn(personInput, "nationalCode")) {
        personData.nationalCode = normalizeNullableText(personInput.nationalCode);
      }
      if (hasOwn(personInput, "birthDate")) {
        personData.birthDate = parseDate(personInput.birthDate);
      }
      if (hasOwn(personInput, "phone")) {
        personData.phone = normalizeNullableText(personInput.phone);
      }
      if (hasOwn(personInput, "description")) {
        personData.description = normalizeNullableText(personInput.description);
      }

      const employeeData = {};
      if (hasOwn(employeeInput, "employeeCode")) {
        employeeData.employeeCode = normalizeNullableText(
          employeeInput.employeeCode,
        );
      }
      if (hasOwn(employeeInput, "employmentType")) {
        employeeData.employmentType = employeeInput.employmentType;
      }
      if (hasOwn(employeeInput, "employmentStatus")) {
        employeeData.employmentStatus = employeeInput.employmentStatus;
      }
      if (hasOwn(employeeInput, "hireDate")) {
        employeeData.hireDate = parseDate(employeeInput.hireDate);
      }
      if (hasOwn(employeeInput, "terminationDate")) {
        employeeData.terminationDate = parseDate(employeeInput.terminationDate);
      }
      if (hasOwn(employeeInput, "contractStartDate")) {
        employeeData.contractStartDate = parseDate(employeeInput.contractStartDate);
      }
      if (hasOwn(employeeInput, "contractEndDate")) {
        employeeData.contractEndDate = parseDate(employeeInput.contractEndDate);
      }
      if (hasOwn(employeeInput, "workEmail")) {
        employeeData.workEmail = normalizeEmail(
          normalizeNullableText(employeeInput.workEmail),
        );
      }
      if (hasOwn(employeeInput, "workPhone")) {
        employeeData.workPhone = normalizeNullableText(employeeInput.workPhone);
      }
      if (hasOwn(employeeInput, "description")) {
        employeeData.description = normalizeNullableText(
          employeeInput.description,
        );
      }

      const userData = {};
      if (hasOwn(userInput, "email")) {
        userData.email = normalizeEmail(userInput.email);
      }
      if (hasOwn(userInput, "isActive")) {
        userData.isActive = userInput.isActive;
      }

      const nextPerson = { ...current.person, ...personData };
      const nextEmployee = {
        ...current,
        ...employeeData,
        hireDate: hasOwn(employeeData, "hireDate")
          ? employeeData.hireDate
          : current.hireDate,
        terminationDate: hasOwn(employeeData, "terminationDate")
          ? employeeData.terminationDate
          : current.terminationDate,
        contractStartDate: hasOwn(employeeData, "contractStartDate")
          ? employeeData.contractStartDate
          : current.contractStartDate,
        contractEndDate: hasOwn(employeeData, "contractEndDate")
          ? employeeData.contractEndDate
          : current.contractEndDate,
        birthDate: hasOwn(personData, "birthDate")
          ? personData.birthDate
          : current.person.birthDate,
      };

      if (
        hasOwn(personData, "firstName") &&
        (typeof personData.firstName !== "string" || !personData.firstName)
      ) {
        throw createError("نام معتبر نیست", 400, "INVALID_NAME");
      }
      if (
        hasOwn(personData, "lastName") &&
        (typeof personData.lastName !== "string" || !personData.lastName)
      ) {
        throw createError("نام خانوادگی معتبر نیست", 400, "INVALID_NAME");
      }

      validateNationalCode(nextPerson.nationalCode);
      validateIranianPhone(nextPerson.phone);

      validateEmploymentDates({
        birthDate: formatDate(nextPerson.birthDate),
        hireDate: formatDate(nextEmployee.hireDate),
        terminationDate: formatDate(nextEmployee.terminationDate),
        contractStartDate: formatDate(nextEmployee.contractStartDate),
        contractEndDate: formatDate(nextEmployee.contractEndDate),
        employmentStatus: nextEmployee.employmentStatus,
      });

      if (Object.keys(personData).length > 0) {
        await tx.person.update({
          where: { id: current.person.id },
          data: personData,
        });
      }

      if (Object.keys(employeeData).length > 0) {
        await tx.employee.update({
          where: { id: employeeId, companyId },
          data: employeeData,
        });
      }

      if (Object.keys(userData).length > 0) {
        if (userData.isActive === false) {
          await assertCanDeactivateUser(tx, current.person.user.id);
        }
        await tx.user.update({
          where: { id: current.person.user.id },
          data: userData,
        });
        if (userData.isActive === false) {
          await revokeUserSessions(tx, current.person.user.id);
        }
      }

      const refreshed = await tx.employee.findFirst({
        where: { id: employeeId, companyId },
        select: employeeDetailSelect,
      });

      await tx.auditLog.create({
        data: {
          companyId,
          userId: actorId,
          action: "EMPLOYEE_UPDATED",
          entityType: "EMPLOYEE",
          entityId: employeeId,
          newValues: {
            person: Object.keys(personData),
            employee: Object.keys(employeeData),
            user: Object.keys(userData),
          },
          ipAddress,
        },
      });

      return mapEmployeeDetail(refreshed);
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    const operationError =
      userInput.isActive === false
        ? await mapLastSuperAdminConflict(fastify.prisma, error)
        : error;
    if (userInput.isActive === false) {
      await recordEmployeeAccountFailure(fastify, {
        companyId,
        actorId,
        userId: targetUserId,
        ipAddress,
        error: operationError,
      });
    }
    mapCreateError(operationError);
  }
};

export const deactivateCompanyEmployee = async (
  fastify,
  { actorId, companyId, employeeId, ipAddress },
) => {
  let targetUserId;
  try {
    return await fastify.prisma.$transaction(async (tx) => {
      await assertOrganizationPermission(
        tx,
        actorId,
        companyId,
        PERMISSIONS.EMPLOYEES_WRITE,
      );

      const current = await tx.employee.findFirst({
        where: { id: employeeId, companyId },
        select: employeeDetailSelect,
      });

      if (!current?.person.user) {
        throw createError(
          "کاربر در شرکت شما پیدا نشد",
          404,
          "COMPANY_EMPLOYEE_NOT_FOUND",
        );
      }
      targetUserId = current.person.user.id;

      const today = parseDate(new Date().toISOString().slice(0, 10));

      await assertCanDeactivateUser(tx, current.person.user.id);
      await tx.user.update({
        where: { id: current.person.user.id },
        data: { isActive: false },
      });
      await revokeUserSessions(tx, current.person.user.id);

      await tx.employee.update({
        where: { id: employeeId, companyId },
        data: {
          employmentStatus: "TERMINATED",
          terminationDate: current.terminationDate ?? today,
        },
      });

      await tx.auditLog.create({
        data: {
          companyId,
          userId: actorId,
          action: "EMPLOYEE_DEACTIVATED",
          entityType: "EMPLOYEE",
          entityId: employeeId,
          newValues: { userId: current.person.user.id },
          ipAddress,
        },
      });

      const refreshed = await tx.employee.findFirst({
        where: { id: employeeId, companyId },
        select: employeeDetailSelect,
      });

      return mapEmployeeDetail(refreshed);
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    const operationError = await mapLastSuperAdminConflict(
      fastify.prisma,
      error,
    );
    await recordEmployeeAccountFailure(fastify, {
      companyId,
      actorId,
      userId: targetUserId,
      ipAddress,
      error: operationError,
    });
    mapCreateError(operationError);
  }
};

const validateNationalCode = (nationalCode) => {
  if (!nationalCode) return;

  if (!/^[0-9]{10}$/.test(nationalCode)) {
    throw createError(
      "کد ملی باید دقیقاً ۱۰ رقم باشد",
      400,
      "INVALID_NATIONAL_CODE",
    );
  }

  if (/^(\d)\1{9}$/.test(nationalCode)) {
    throw createError(
      "کد ملی وارد شده معتبر نیست",
      400,
      "INVALID_NATIONAL_CODE",
    );
  }

  const digits = [...nationalCode].map(Number);

  const sum = digits
    .slice(0, 9)
    .reduce((total, digit, index) => total + digit * (10 - index), 0);

  const remainder = sum % 11;
  const controlDigit = remainder < 2 ? remainder : 11 - remainder;

  if (digits[9] !== controlDigit) {
    throw createError(
      "کد ملی وارد شده معتبر نیست",
      400,
      "INVALID_NATIONAL_CODE",
    );
  }
};

const validateIranianPhone = (phone) => {
  if (!phone) return;

  if (!/^09[0-9]{9}$/.test(phone)) {
    throw createError(
      "شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود",
      400,
      "INVALID_PHONE",
    );
  }
};

const validateEmploymentDates = ({
  birthDate,
  hireDate,
  terminationDate,
  contractStartDate,
  contractEndDate,
  employmentStatus,
}) => {
  if (birthDate && hireDate && hireDate < birthDate) {
    throw createError(
      "تاریخ استخدام نمی‌تواند قبل از تاریخ تولد باشد",
      400,
      "INVALID_EMPLOYMENT_DATE",
    );
  }

  if (hireDate && terminationDate && terminationDate < hireDate) {
    throw createError(
      "تاریخ خاتمه همکاری نمی‌تواند قبل از تاریخ استخدام باشد",
      400,
      "INVALID_TERMINATION_DATE",
    );
  }

  if (
    contractStartDate &&
    contractEndDate &&
    contractEndDate < contractStartDate
  ) {
    throw createError(
      "تاریخ پایان قرارداد نمی‌تواند قبل از تاریخ شروع باشد",
      400,
      "INVALID_CONTRACT_DATE",
    );
  }

  if (employmentStatus === "TERMINATED" && !terminationDate) {
    throw createError(
      "برای وضعیت خاتمه همکاری، تاریخ خاتمه الزامی است",
      400,
      "TERMINATION_DATE_REQUIRED",
    );
  }
};

const mapCreateError = (error) => {
  if (error.code === "P2002") {
    const target = error.meta?.target;

    const fields = Array.isArray(target)
      ? target
      : typeof target === "string"
        ? [target]
        : [];

    const hasField = (...names) =>
      fields.some((field) =>
        names.some((name) => String(field).includes(name)),
      );

    if (hasField("username")) {
      throw createError(
        "نام کاربری قبلاً ثبت شده است",
        409,
        "USERNAME_ALREADY_EXISTS",
      );
    }

    if (hasField("email", "work_email")) {
      throw createError("ایمیل قبلاً ثبت شده است", 409, "EMAIL_ALREADY_EXISTS");
    }

    if (hasField("national_code")) {
      throw createError(
        "کد ملی قبلاً ثبت شده است",
        409,
        "NATIONAL_CODE_ALREADY_EXISTS",
      );
    }

    if (hasField("employee_code")) {
      throw createError(
        "کد پرسنلی در این شرکت قبلاً ثبت شده است",
        409,
        "EMPLOYEE_CODE_ALREADY_EXISTS",
      );
    }

    if (hasField("phone")) {
      throw createError(
        "شماره تلفن قبلاً ثبت شده است",
        409,
        "PHONE_ALREADY_EXISTS",
      );
    }

    throw createError("اطلاعات تکراری است", 409, "DUPLICATE_RECORD");
  }

  if (error.code === "P2003") {
    throw createError(
      "اطلاعات ارجاعی انتخاب‌شده معتبر نیست",
      400,
      "INVALID_REFERENCE",
    );
  }

  if (error.code === "P2025") {
    throw createError("رکورد موردنظر پیدا نشد", 404, "RECORD_NOT_FOUND");
  }

  throw error;
};

const createOrganizationAssignmentsOnHire = async (
  tx,
  {
    companyId,
    employeeId,
    createdById,
    organizationAssignment,
    ipAddress,
  },
) => {
  const { jobId, positionId, workDepartmentId } = organizationAssignment;
  const startDate = parseDate(organizationAssignment.startDate);

  if (!startDate) {
    throw createError(
      "تاریخ شروع انتساب سازمانی معتبر نیست",
      400,
      "INVALID_ASSIGNMENT_START_DATE",
    );
  }

  validatePositionAssignmentDateRange(startDate, null);
  validateJobAssignmentDateRange(startDate, null);

  await assertOrganizationPermission(
    tx,
    createdById,
    companyId,
    PERMISSIONS.POSITION_ASSIGNMENTS_WRITE,
  );

  await assertValidWorkDepartment(tx, companyId, workDepartmentId);

  const positions = await tx.$queryRaw`
    SELECT id FROM positions
    WHERE id = ${positionId}::uuid
      AND company_id = ${companyId}::uuid
      AND status = 'ACTIVE'::"ActiveStatus"
    FOR UPDATE
  `;
  if (!positions[0]) {
    throw createError("پست انتخاب‌شده پیدا نشد یا فعال نیست", 400, "INVALID_POSITION");
  }

  const jobs = await tx.$queryRaw`
    SELECT id FROM jobs
    WHERE id = ${jobId}::uuid
      AND company_id = ${companyId}::uuid
      AND status = 'ACTIVE'::"ActiveStatus"
    FOR UPDATE
  `;
  if (!jobs[0]) {
    throw createError("شغل انتخاب‌شده پیدا نشد یا فعال نیست", 400, "INVALID_JOB");
  }

  await demoteOverlappingPrimaryPositionAssignments(
    tx,
    { companyId, employeeId },
    { startDate, endDate: null },
  );
  await demoteOverlappingPrimaryJobAssignments(
    tx,
    { companyId, employeeId },
    { startDate, endDate: null },
  );

  const positionAssignment = await tx.employeePositionAssignment.create({
    data: {
      companyId,
      employeeId,
      positionId,
      workDepartmentId,
      assignmentType: "PRIMARY",
      isPrimary: true,
      startDate,
      endDate: null,
      allocationPercentage: null,
      status: "ACTIVE",
    },
    select: { id: true },
  });

  const jobAssignment = await tx.employeeJobAssignment.create({
    data: {
      companyId,
      employeeId,
      jobId,
      isPrimary: true,
      proficiencyLevel: null,
      startDate,
      endDate: null,
      status: "ACTIVE",
      description: null,
    },
    select: { id: true },
  });

  await tx.auditLog.create({
    data: {
      companyId,
      userId: createdById,
      action: "EMPLOYEE_POSITION_ASSIGNMENT_CREATED",
      entityType: "EMPLOYEE_POSITION_ASSIGNMENT",
      entityId: positionAssignment.id,
      newValues: {
        employeeId,
        positionId,
        workDepartmentId,
        source: "EMPLOYEE_CREATE",
      },
      ipAddress,
    },
  });

  await tx.auditLog.create({
    data: {
      companyId,
      userId: createdById,
      action: "EMPLOYEE_JOB_ASSIGNMENT_CREATED",
      entityType: "EMPLOYEE_JOB_ASSIGNMENT",
      entityId: jobAssignment.id,
      newValues: { employeeId, jobId, source: "EMPLOYEE_CREATE" },
      ipAddress,
    },
  });

  return { positionAssignmentId: positionAssignment.id, jobAssignmentId: jobAssignment.id };
};

export const createEmployee = async (
  fastify,
  {
    companyId,
    person: personInput,
    user: userInput,
    employee: employeeInput = {},
    organizationAssignment,
    createdById,
    ipAddress,
  },
) => {
  // 1. Normalize input

  const firstName = normalizeText(personInput.firstName);
  const lastName = normalizeText(personInput.lastName);

  const username = normalizeText(userInput.username);
  const email = normalizeEmail(userInput.email);

  const nationalCode = normalizeNullableText(personInput.nationalCode);

  const phone = normalizeNullableText(personInput.phone);

  const employeeCodeInput = normalizeNullableText(employeeInput.employeeCode);

  const workEmail = normalizeEmail(
    normalizeNullableText(employeeInput.workEmail),
  );

  const workPhone = normalizeNullableText(employeeInput.workPhone);

  const fatherName = normalizeNullableText(personInput.fatherName);

  const description = normalizeNullableText(employeeInput.description);

  // 2. Validate required fields

  if (
    !firstName ||
    !lastName ||
    !username ||
    !email ||
    !companyId ||
    !createdById ||
    !userInput.password ||
    !organizationAssignment?.jobId ||
    !organizationAssignment?.positionId ||
    !organizationAssignment?.workDepartmentId ||
    !organizationAssignment?.startDate
  ) {
    throw createError(
      "اطلاعات ضروری کارمند و انتساب سازمانی (شغل، پست، واحد) نمی‌توانند خالی باشند",
      400,
      "REQUIRED_FIELD_EMPTY",
    );
  }

  // 3. Validate password byte length

  if (Buffer.byteLength(userInput.password, "utf8") > 72) {
    throw createError(
      "رمز عبور نباید بیشتر از ۷۲ بایت باشد",
      400,
      "PASSWORD_TOO_LONG",
    );
  }

  // 4. Validate national code and phone

  validateNationalCode(nationalCode);
  validateIranianPhone(phone);

  // 5. Validate dates

  validateEmploymentDates({
    birthDate: personInput.birthDate,
    hireDate: employeeInput.hireDate,
    terminationDate: employeeInput.terminationDate,
    contractStartDate: employeeInput.contractStartDate,
    contractEndDate: employeeInput.contractEndDate,
    employmentStatus: employeeInput.employmentStatus,
  });

  // 6. Check company admin permission before hashing

  await assertOrganizationPermission(
    fastify.prisma,
    createdById,
    companyId,
    PERMISSIONS.EMPLOYEES_WRITE,
  );

  // 7. Hash password outside transaction

  const passwordHash = await hashPassword(userInput.password);

  try {
    return await fastify.prisma.$transaction(async (tx) => {
      // 8. Check permission again inside transaction

      await assertOrganizationPermission(
        tx,
        createdById,
        companyId,
        PERMISSIONS.EMPLOYEES_WRITE,
      );

      // 9. Find system EMPLOYEE role

      const employeeRole = await tx.role.findFirst({
        where: {
          companyId: null,
          code: "EMPLOYEE",
        },
        select: {
          id: true,
        },
      });

      if (!employeeRole) {
        throw createError(
          "نقش کارمند در سیستم تعریف نشده است",
          500,
          "SYSTEM_ROLE_NOT_FOUND",
        );
      }

      // 10. Create person

      const person = await tx.person.create({
        data: {
          firstName,
          lastName,
          fatherName,
          nationalCode,
          birthDate: parseDate(personInput.birthDate),
          phone,
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          phone: true,
        },
      });

      // 11. Create user

      const user = await tx.user.create({
        data: {
          personId: person.id,
          username,
          email,
          passwordHash,
          isActive: true,
        },
        select: {
          id: true,
          username: true,
          email: true,
        },
      });

      // 12. Create employee

      const employeeCode =
        employeeCodeInput ??
        (await allocateCompanyCode(tx, companyId, "EMP"));

      const employee = await tx.employee.create({
        data: {
          companyId,
          personId: person.id,
          employeeCode,
          employmentType: employeeInput.employmentType,
          employmentStatus: employeeInput.employmentStatus,
          hireDate: parseDate(employeeInput.hireDate),
          terminationDate: parseDate(employeeInput.terminationDate),
          contractStartDate: parseDate(employeeInput.contractStartDate),
          contractEndDate: parseDate(employeeInput.contractEndDate),
          workEmail,
          workPhone,
          description,
        },
        select: {
          id: true,
          companyId: true,
          employeeCode: true,
          employmentType: true,
          employmentStatus: true,
          hireDate: true,
          terminationDate: true,
          contractStartDate: true,
          contractEndDate: true,
          workEmail: true,
          workPhone: true,
        },
      });

      // 13. Assign EMPLOYEE role to user in company

      await tx.userCompanyRole.create({
        data: {
          userId: user.id,
          companyId,
          roleId: employeeRole.id,
        },
      });

      const assignmentIds = await createOrganizationAssignmentsOnHire(tx, {
        companyId,
        employeeId: employee.id,
        createdById,
        organizationAssignment,
        ipAddress,
      });

      // 14. Create audit log

      await tx.auditLog.create({
        data: {
          companyId,
          userId: createdById,
          action: "EMPLOYEE_CREATED",
          entityType: "EMPLOYEE",
          entityId: employee.id,
          newValues: {
            employeeId: employee.id,
            userId: user.id,
            username: user.username,
            email: user.email,
          },
          ipAddress,
        },
      });

      // 15. Return created records

      return {
        employee,
        user,
        person,
        organizationAssignment: assignmentIds,
      };
    });
  } catch (error) {
    mapCreateError(error);
  }
};
