import { createError } from "../../errors/error.js";
import { formatDate, parseDate } from "../../utils/dates.js";
import {
  abortEmployeeResumeFile,
  commitEmployeeResumeFile,
  deleteUploadByKey,
  saveEmployeeResumeFile,
} from "../../utils/storage.js";
import { sendResumeFileKeyAsDownload } from "./resume-download.service.js";
import {
  SELF_RESUME_DOWNLOAD_API_PATH,
  toResumeFileResponse,
} from "./resume-storage-path.service.js";
import {
  normalizeEmail,
  normalizeNullableText,
  normalizeText,
} from "../../utils/text.js";
import { getAuthenticatedEmployee } from "./personProfileContext.js";

const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
  fatherName: true,
  nationalCode: true,
  birthDate: true,
  phone: true,
  description: true,
  resume: true,
  resumeFileKey: true,
};

const employeeSelect = {
  id: true,
  companyId: true,
  employeeCode: true,
  employmentType: true,
  employmentStatus: true,
  hireDate: true,
  terminationDate: true,
  contractStartDate: true,
  contractEndDate: true,
  person: {
    select: {
      ...personSelect,
      user: {
        select: {
          id: true,
          email: true,
        },
      },
    },
  },
};

const personFields = [
  "firstName",
  "lastName",
  "fatherName",
  "nationalCode",
  "birthDate",
  "phone",
  "description",
];

const employeeFields = [
  "employeeCode",
  "employmentType",
  "employmentStatus",
  "hireDate",
  "terminationDate",
  "contractStartDate",
  "contractEndDate",
];

const nullablePersonFields = new Set([
  "fatherName",
  "nationalCode",
  "phone",
  "description",
]);

const datePersonFields = new Set(["birthDate"]);

const dateEmployeeFields = new Set([
  "hireDate",
  "terminationDate",
  "contractStartDate",
  "contractEndDate",
]);

const toResponse = (person, employee) => ({
  id: person.id,
  email: person.user?.email ?? null,

  firstName: person.firstName,
  lastName: person.lastName,
  fatherName: person.fatherName,
  nationalCode: person.nationalCode,
  birthDate: formatDate(person.birthDate),
  phone: person.phone,
  description: person.description,
  resumeFile: toResumeFileResponse(
    person.resumeFileKey,
    SELF_RESUME_DOWNLOAD_API_PATH,
  ),

  employeeCode: employee.employeeCode,
  employmentType: employee.employmentType,
  employmentStatus: employee.employmentStatus,

  hireDate: formatDate(employee.hireDate),
  terminationDate: formatDate(employee.terminationDate),
  contractStartDate: formatDate(employee.contractStartDate),
  contractEndDate: formatDate(employee.contractEndDate),
});

const validateDateRanges = ({
  birthDate,
  hireDate,
  terminationDate,
  contractStartDate,
  contractEndDate,
}) => {
  if (hireDate && birthDate && hireDate < birthDate) {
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
};

const buildPersonData = (input) => {
  const data = {};

  for (const field of personFields) {
    if (!Object.prototype.hasOwnProperty.call(input, field)) {
      continue;
    }

    const value = input[field];

    if (datePersonFields.has(field)) {
      data[field] = parseDate(value);
    } else if (nullablePersonFields.has(field)) {
      data[field] = normalizeNullableText(value);
    } else {
      data[field] = normalizeText(value);
    }
  }

  return data;
};

const buildEmployeeData = (input) => {
  const data = {};

  for (const field of employeeFields) {
    if (!Object.prototype.hasOwnProperty.call(input, field)) {
      continue;
    }

    const value = input[field];

    if (dateEmployeeFields.has(field)) {
      data[field] = parseDate(value);
    } else if (field === "employeeCode") {
      data[field] = normalizeNullableText(value);
    } else {
      data[field] = value;
    }
  }

  return data;
};

const validateEmploymentDates = (
  employee,
  person,
  personData,
  employeeData,
) => {
  const nextBirthDate = Object.prototype.hasOwnProperty.call(
    personData,
    "birthDate",
  )
    ? personData.birthDate
    : person.birthDate;

  const nextHireDate = Object.prototype.hasOwnProperty.call(
    employeeData,
    "hireDate",
  )
    ? employeeData.hireDate
    : employee.hireDate;

  const nextTerminationDate = Object.prototype.hasOwnProperty.call(
    employeeData,
    "terminationDate",
  )
    ? employeeData.terminationDate
    : employee.terminationDate;

  const nextContractStartDate = Object.prototype.hasOwnProperty.call(
    employeeData,
    "contractStartDate",
  )
    ? employeeData.contractStartDate
    : employee.contractStartDate;

  const nextContractEndDate = Object.prototype.hasOwnProperty.call(
    employeeData,
    "contractEndDate",
  )
    ? employeeData.contractEndDate
    : employee.contractEndDate;

  const nextEmploymentStatus = Object.prototype.hasOwnProperty.call(
    employeeData,
    "employmentStatus",
  )
    ? employeeData.employmentStatus
    : employee.employmentStatus;

  validateDateRanges({
    birthDate: nextBirthDate,
    hireDate: nextHireDate,
    terminationDate: nextTerminationDate,
    contractStartDate: nextContractStartDate,
    contractEndDate: nextContractEndDate,
  });

  if (nextEmploymentStatus === "TERMINATED" && !nextTerminationDate) {
    throw createError(
      "برای وضعیت خاتمه همکاری، تاریخ خاتمه الزامی است",
      400,
      "TERMINATION_DATE_REQUIRED",
    );
  }
};

const validateUniqueFields = async (tx, context, personData, employeeData) => {
  if (
    Object.prototype.hasOwnProperty.call(personData, "nationalCode") &&
    personData.nationalCode
  ) {
    const duplicate = await tx.person.findFirst({
      where: {
        nationalCode: personData.nationalCode,
        id: {
          not: context.personId,
        },
      },
      select: {
        id: true,
      },
    });

    if (duplicate) {
      throw createError(
        "کد ملی قبلاً ثبت شده است",
        409,
        "NATIONAL_CODE_ALREADY_EXISTS",
      );
    }
  }

  if (
    Object.prototype.hasOwnProperty.call(employeeData, "employeeCode") &&
    employeeData.employeeCode
  ) {
    const duplicate = await tx.employee.findFirst({
      where: {
        companyId: context.companyId,
        employeeCode: employeeData.employeeCode,
        id: {
          not: context.id,
        },
      },
      select: {
        id: true,
      },
    });

    if (duplicate) {
      throw createError(
        "کد پرسنلی در این شرکت قبلاً ثبت شده است",
        409,
        "EMPLOYEE_CODE_ALREADY_EXISTS",
      );
    }
  }
};

const handlePrismaError = (error) => {
  if (error.code === "P2002") {
    const target = Array.isArray(error.meta?.target)
      ? error.meta.target.join(" ")
      : String(error.meta?.target ?? "");

    if (target.includes("nationalCode") || target.includes("national_code")) {
      throw createError(
        "کد ملی قبلاً ثبت شده است",
        409,
        "NATIONAL_CODE_ALREADY_EXISTS",
      );
    }

    if (target.includes("employeeCode") || target.includes("employee_code")) {
      throw createError(
        "کد پرسنلی در این شرکت قبلاً ثبت شده است",
        409,
        "EMPLOYEE_CODE_ALREADY_EXISTS",
      );
    }

    throw createError(
      "مقدار تکراری در اطلاعات وارد شده وجود دارد",
      409,
      "DUPLICATE_PROFILE_VALUE",
    );
  }

  if (error.code === "P2025") {
    throw createError("اطلاعات کارمند پیدا نشد", 404, "EMPLOYEE_NOT_FOUND");
  }

  throw error;
};

export const getPersonBasicProfile = async (fastify, userId) => {
  const context = await getAuthenticatedEmployee(fastify.prisma, userId);

  const employee = await fastify.prisma.employee.findUnique({
    where: {
      id: context.id,
      companyId: context.companyId,
    },
    select: employeeSelect,
  });

  if (!employee) {
    throw createError("اطلاعات کارمند پیدا نشد", 404, "EMPLOYEE_NOT_FOUND");
  }

  return toResponse(employee.person, employee);
};

const loadResumeStorageContextForUser = async (prisma, userId) => {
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
      employeeCode: true,
      company: {
        select: {
          id: true,
          name: true,
        },
      },
      person: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
        },
      },
    },
  });

  if (!employee) {
    throw createError("اطلاعات کارمند پیدا نشد", 404, "EMPLOYEE_NOT_FOUND");
  }

  return employee;
};

const mapResumeUploadError = (error) => {
  if (error.statusCode) {
    throw error;
  }
  if (error.code === "FILE_TOO_LARGE") {
    throw createError(
      "حجم رزومه نباید بیشتر از ۵ مگابایت باشد",
      400,
      "RESUME_FILE_TOO_LARGE",
    );
  }
  if (error.code === "UNSUPPORTED_RESUME_TYPE") {
    throw createError(
      "فقط فایل PDF یا Word برای رزومه مجاز است",
      400,
      "UNSUPPORTED_RESUME_TYPE",
    );
  }
  throw error;
};

export const uploadPersonResume = async (
  fastify,
  userId,
  file,
  { downloadApiPath = SELF_RESUME_DOWNLOAD_API_PATH } = {},
) => {
  if (!file) {
    throw createError("فایل رزومه ارسال نشده است", 400, "RESUME_FILE_REQUIRED");
  }

  /** @type {{ key: string; stagingPath: string } | null} */
  let stagedUpload = null;

  try {
    const employee = await loadResumeStorageContextForUser(
      fastify.prisma,
      userId,
    );

    const saved = await saveEmployeeResumeFile(file, {
      companyId: employee.company.id,
      companyName: employee.company.name,
      firstName: employee.person.firstName,
      lastName: employee.person.lastName,
      employeeCode: employee.employeeCode,
    });
    stagedUpload = saved;

    const person = await fastify.prisma.person.findUnique({
      where: { id: employee.person.id },
      select: { resumeFileKey: true },
    });

    const previousKey = person?.resumeFileKey ?? null;

    await fastify.prisma.person.update({
      where: { id: employee.person.id },
      data: {
        resumeFileKey: saved.key,
        resume: null,
      },
    });

    await commitEmployeeResumeFile(saved);
    stagedUpload = null;

    if (previousKey && previousKey !== saved.key) {
      await deleteUploadByKey(previousKey);
    }

    return {
      resumeFile: {
        ...toResumeFileResponse(saved.key, downloadApiPath),
        originalFilename: saved.originalFilename,
        mimeType: saved.mimeType,
        size: saved.size,
      },
    };
  } catch (error) {
    if (stagedUpload) {
      await abortEmployeeResumeFile(stagedUpload);
    }
    mapResumeUploadError(error);
  }
};

export const streamPersonResumeDownload = async (fastify, userId, reply) => {
  const employee = await loadResumeStorageContextForUser(
    fastify.prisma,
    userId,
  );
  const person = await fastify.prisma.person.findUnique({
    where: { id: employee.person.id },
    select: { resumeFileKey: true },
  });

  return sendResumeFileKeyAsDownload(reply, person?.resumeFileKey ?? null);
};

export const removePersonResume = async (fastify, userId) => {
  const context = await getAuthenticatedEmployee(fastify.prisma, userId);
  const person = await fastify.prisma.person.findUnique({
    where: { id: context.personId },
    select: { resumeFileKey: true },
  });

  if (!person?.resumeFileKey) {
    return { resumeFile: null };
  }

  await deleteUploadByKey(person.resumeFileKey);
  await fastify.prisma.person.update({
    where: { id: context.personId },
    data: { resumeFileKey: null },
  });

  return { resumeFile: null };
};

export const updatePersonBasicProfile = async (fastify, userId, input) => {
  try {
    return await fastify.prisma.$transaction(async (tx) => {
      const context = await getAuthenticatedEmployee(tx, userId);

      const employee = await tx.employee.findUnique({
        where: {
          id: context.id,
          companyId: context.companyId,
        },
        select: employeeSelect,
      });

      if (!employee) {
        throw createError("اطلاعات کارمند پیدا نشد", 404, "EMPLOYEE_NOT_FOUND");
      }

      const personData = buildPersonData(input);
      const employeeData = buildEmployeeData(input);

      await validateUniqueFields(tx, context, personData, employeeData);

      validateEmploymentDates(
        employee,
        employee.person,
        personData,
        employeeData,
      );

      if (Object.keys(personData).length > 0) {
        await tx.person.update({
          where: {
            id: context.personId,
          },
          data: personData,
        });
      }

      if (Object.keys(employeeData).length > 0) {
        await tx.employee.update({
          where: {
            id: context.id,
            companyId: context.companyId,
          },
          data: employeeData,
        });
      }

      if (Object.prototype.hasOwnProperty.call(input, "email")) {
        const nextEmail = normalizeEmail(normalizeNullableText(input.email));
        if (!nextEmail) {
          throw createError("ایمیل معتبر نیست", 400, "INVALID_EMAIL");
        }
        await tx.user.update({
          where: { id: employee.person.user.id },
          data: { email: nextEmail },
        });
      }

      const updated = await tx.employee.findUnique({
        where: {
          id: context.id,
          companyId: context.companyId,
        },
        select: employeeSelect,
      });

      if (!updated) {
        throw createError("اطلاعات کارمند پیدا نشد", 404, "EMPLOYEE_NOT_FOUND");
      }

      return toResponse(updated.person, updated);
    });
  } catch (error) {
    if (error.code === "P2002" || error.code === "P2025") {
      handlePrismaError(error);
    }

    throw error;
  }
};
