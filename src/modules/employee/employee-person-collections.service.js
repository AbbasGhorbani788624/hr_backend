import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { assertOrganizationPermission } from "../rbac/organization.authorization.js";
import {
  getPersonCompetenciesProfile,
  updatePersonCompetenciesProfile,
} from "../person-profile/person-competencies.service.js";
import {
  removePersonResume,
  uploadPersonResume,
} from "../person-profile/person-basic.service.js";
import { sendResumeFileKeyAsDownload } from "../person-profile/resume-download.service.js";
import {
  buildEmployeeResumeDownloadApiPath,
  toResumeFileResponse,
} from "../person-profile/resume-storage-path.service.js";

const assertEmployeeInCompany = async (tx, companyId, employeeId) => {
  const employee = await tx.employee.findFirst({
    where: { id: employeeId, companyId },
    select: { id: true },
  });
  if (!employee) {
    throw createError("کارمند در این شرکت یافت نشد", 404, "COMPANY_EMPLOYEE_NOT_FOUND");
  }
};

const toResumeFile = (resumeFileKey, companyId, employeeId) =>
  toResumeFileResponse(
    resumeFileKey,
    buildEmployeeResumeDownloadApiPath(companyId, employeeId),
  );

const resolveEmployeeAuth = async (prisma, companyId, employeeId) => {
  const row = await prisma.employee.findFirst({
    where: { id: employeeId, companyId },
    select: {
      person: {
        select: {
          id: true,
          resumeFileKey: true,
          user: { select: { id: true } },
        },
      },
    },
  });

  if (!row?.person?.user?.id) {
    throw createError("کارمند یا حساب کاربری یافت نشد", 404, "COMPANY_EMPLOYEE_NOT_FOUND");
  }

  return {
    userId: row.person.user.id,
    personId: row.person.id,
    resumeFileKey: row.person.resumeFileKey,
  };
};

const pickCollections = (profile, resumeFileKey, companyId, employeeId) => ({
  educations: profile.educations,
  experiences: profile.experiences,
  trainings: profile.trainings,
  resumeFile: toResumeFile(resumeFileKey, companyId, employeeId),
});

export const getEmployeePersonCollections = async (
  fastify,
  { userId, companyId, employeeId },
) => {
  await assertOrganizationPermission(
    fastify.prisma,
    userId,
    companyId,
    PERMISSIONS.EMPLOYEES_READ,
  );
  await assertEmployeeInCompany(fastify.prisma, companyId, employeeId);

  const auth = await resolveEmployeeAuth(fastify.prisma, companyId, employeeId);
  const profile = await getPersonCompetenciesProfile(fastify, auth.userId);

  return pickCollections(
    profile,
    auth.resumeFileKey,
    companyId,
    employeeId,
  );
};

export const patchEmployeePersonCollections = async (
  fastify,
  { userId, companyId, employeeId, input },
) => {
  await assertOrganizationPermission(
    fastify.prisma,
    userId,
    companyId,
    PERMISSIONS.EMPLOYEES_WRITE,
  );
  await assertEmployeeInCompany(fastify.prisma, companyId, employeeId);

  const auth = await resolveEmployeeAuth(fastify.prisma, companyId, employeeId);
  const profile = await updatePersonCompetenciesProfile(
    fastify,
    auth.userId,
    input,
  );

  const person = await fastify.prisma.person.findUnique({
    where: { id: auth.personId },
    select: { resumeFileKey: true },
  });

  return pickCollections(
    profile,
    person?.resumeFileKey ?? auth.resumeFileKey,
    companyId,
    employeeId,
  );
};

export const uploadEmployeePersonResume = async (
  fastify,
  { userId, companyId, employeeId, file },
) => {
  await assertOrganizationPermission(
    fastify.prisma,
    userId,
    companyId,
    PERMISSIONS.EMPLOYEES_WRITE,
  );
  await assertEmployeeInCompany(fastify.prisma, companyId, employeeId);

  const auth = await resolveEmployeeAuth(fastify.prisma, companyId, employeeId);
  return uploadPersonResume(fastify, auth.userId, file, {
    downloadApiPath: buildEmployeeResumeDownloadApiPath(companyId, employeeId),
  });
};

export const deleteEmployeePersonResume = async (
  fastify,
  { userId, companyId, employeeId },
) => {
  await assertOrganizationPermission(
    fastify.prisma,
    userId,
    companyId,
    PERMISSIONS.EMPLOYEES_WRITE,
  );
  await assertEmployeeInCompany(fastify.prisma, companyId, employeeId);

  const auth = await resolveEmployeeAuth(fastify.prisma, companyId, employeeId);
  return removePersonResume(fastify, auth.userId);
};

export const downloadEmployeePersonResume = async (
  fastify,
  { userId, companyId, employeeId },
  reply,
) => {
  await assertOrganizationPermission(
    fastify.prisma,
    userId,
    companyId,
    PERMISSIONS.EMPLOYEES_READ,
  );
  await assertEmployeeInCompany(fastify.prisma, companyId, employeeId);

  const auth = await resolveEmployeeAuth(fastify.prisma, companyId, employeeId);
  const person = await fastify.prisma.person.findUnique({
    where: { id: auth.personId },
    select: { resumeFileKey: true },
  });

  return sendResumeFileKeyAsDownload(reply, person?.resumeFileKey ?? null);
};