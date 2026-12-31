import { created, success } from "../../utils/response.js";
import { getOrgStructureVersionDraftValidation } from "./org-structure-version-draft.validation.js";
import {
  createDraftDepartment,
  createDraftJob,
  createDraftJobFamily,
  createDraftJobLevel,
  createDraftOrgLevel,
  createDraftPosition,
  deleteDraftDepartment,
  deleteDraftJob,
  deleteDraftJobFamily,
  deleteDraftJobLevel,
  deleteDraftOrgLevel,
  deleteDraftPosition,
  deleteDraftPositionJobLink,
  deleteProposedOrgStructureVersion,
  listDraftEditableContent,
  moveDraftPosition,
  patchOrgStructureVersionDraftMeta,
  reparentDraftDepartment,
  replaceDraftPositionRelations,
  updateDraftDepartment,
  updateDraftJob,
  updateDraftOrgLevel,
  updateDraftPosition,
  upsertDraftPositionJobLink,
} from "./org-structure-version-draft.service.js";
import {
  applyDraftEmployeePlacement,
  changeDraftJobAssignment,
  createDraftJobAssignment,
  createDraftPositionAssignment,
  endDraftPositionAssignment,
  listDraftEmployeeAssignments,
  patchDraftPositionAssignment,
} from "./org-structure-version-draft-assignments.service.js";

const actorUserId = (request) => request.auth.userId;
const params = (request) => ({
  companyId: request.params.companyId,
  versionId: request.params.versionId,
});

export const draftValidation = async (request, reply) => {
  const result = await getOrgStructureVersionDraftValidation(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
    effectiveFrom: request.query.effectiveFrom ?? null,
  });
  return success(reply, result);
};

export const draftContent = async (request, reply) => {
  const result = await listDraftEditableContent(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
  });
  return success(reply, result);
};

export const patchMeta = async (request, reply) => {
  const result = await patchOrgStructureVersionDraftMeta(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
    ...request.body,
  });
  return success(reply, result, "متادیتای نسخه پیشنهادی به‌روز شد");
};

export const removeVersion = async (request, reply) => {
  const result = await deleteProposedOrgStructureVersion(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
  });
  return success(reply, result, "نسخه پیشنهادی حذف شد");
};

export const createDepartment = async (request, reply) => {
  const result = await createDraftDepartment(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return created(reply, result, "واحد در نسخه پیشنهادی ایجاد شد");
};

export const updateDepartment = async (request, reply) => {
  const result = await updateDraftDepartment(request.server.prisma, {
    ...params(request),
    versionId: request.params.versionId,
    entityId: request.params.entityId,
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return success(reply, result, "واحد در نسخه پیشنهادی به‌روز شد");
};

export const deleteDepartment = async (request, reply) => {
  const result = await deleteDraftDepartment(request.server.prisma, {
    ...params(request),
    entityId: request.params.entityId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result, "واحد از نسخه پیشنهادی حذف شد");
};

export const reparentDepartment = async (request, reply) => {
  const result = await reparentDraftDepartment(request.server.prisma, {
    ...params(request),
    entityId: request.params.entityId,
    actorUserId: actorUserId(request),
    parentEntityId: request.body.parentEntityId,
  });
  return success(reply, result, "والد واحد در نسخه تغییر کرد");
};

export const createPosition = async (request, reply) => {
  const result = await createDraftPosition(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return created(reply, result, "پست در نسخه پیشنهادی ایجاد شد");
};

export const updatePosition = async (request, reply) => {
  const result = await updateDraftPosition(request.server.prisma, {
    ...params(request),
    entityId: request.params.entityId,
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return success(reply, result, "پست در نسخه پیشنهادی به‌روز شد");
};

export const deletePosition = async (request, reply) => {
  const result = await deleteDraftPosition(request.server.prisma, {
    ...params(request),
    entityId: request.params.entityId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result, "پست از نسخه پیشنهادی حذف شد");
};

export const movePosition = async (request, reply) => {
  const result = await moveDraftPosition(request.server.prisma, {
    ...params(request),
    entityId: request.params.entityId,
    actorUserId: actorUserId(request),
    departmentEntityId: request.body.departmentEntityId,
  });
  return success(reply, result, "واحد پست در نسخه تغییر کرد");
};

export const replacePositionRelations = async (request, reply) => {
  const result = await replaceDraftPositionRelations(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
    relations: request.body.relations,
  });
  return success(reply, result, "روابط مدیریتی نسخه به‌روز شد");
};

export const createJobFamily = async (request, reply) => {
  const result = await createDraftJobFamily(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return created(reply, result, "خانواده شغلی در نسخه ایجاد شد");
};

export const createJobLevel = async (request, reply) => {
  const result = await createDraftJobLevel(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return created(reply, result, "رده شغلی در نسخه ایجاد شد");
};

export const createOrgLevel = async (request, reply) => {
  const result = await createDraftOrgLevel(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return created(reply, result, "رده سازمانی در نسخه ایجاد شد");
};

export const updateOrgLevel = async (request, reply) => {
  const result = await updateDraftOrgLevel(request.server.prisma, {
    ...params(request),
    entityId: request.params.entityId,
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return success(reply, result, "رده سازمانی در نسخه به‌روز شد");
};

export const createJob = async (request, reply) => {
  const result = await createDraftJob(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return created(reply, result, "شغل در نسخه ایجاد شد");
};

export const updateJob = async (request, reply) => {
  const result = await updateDraftJob(request.server.prisma, {
    ...params(request),
    entityId: request.params.entityId,
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return success(reply, result, "شغل در نسخه پیشنهادی به‌روز شد");
};

export const deleteJobFamily = async (request, reply) => {
  const result = await deleteDraftJobFamily(request.server.prisma, {
    ...params(request),
    entityId: request.params.entityId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result, "خانواده شغلی از نسخه حذف شد");
};

export const deleteJobLevel = async (request, reply) => {
  const result = await deleteDraftJobLevel(request.server.prisma, {
    ...params(request),
    entityId: request.params.entityId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result, "رده شغلی از نسخه حذف شد");
};

export const deleteOrgLevel = async (request, reply) => {
  const result = await deleteDraftOrgLevel(request.server.prisma, {
    ...params(request),
    entityId: request.params.entityId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result, "رده سازمانی از نسخه حذف شد");
};

export const deleteJob = async (request, reply) => {
  const result = await deleteDraftJob(request.server.prisma, {
    ...params(request),
    entityId: request.params.entityId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result, "شغل از نسخه حذف شد");
};

export const upsertPositionJobLink = async (request, reply) => {
  const result = await upsertDraftPositionJobLink(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
    ...request.body,
  });
  return success(reply, result, "پیوند پست–شغل در نسخه ذخیره شد");
};

export const deletePositionJobLink = async (request, reply) => {
  const result = await deleteDraftPositionJobLink(request.server.prisma, {
    ...params(request),
    actorUserId: actorUserId(request),
    positionEntityId: request.body.positionEntityId,
    jobEntityId: request.body.jobEntityId,
  });
  return success(reply, result, "پیوند پست–شغل حذف شد");
};

export const listEmployeeAssignments = async (request, reply) => {
  const result = await listDraftEmployeeAssignments(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    employeeId: request.params.employeeId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result);
};

export const createPositionAssignment = async (request, reply) => {
  const result = await createDraftPositionAssignment(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    employeeId: request.params.employeeId,
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return created(reply, result, "انتساب پست در نسخه ثبت شد");
};

export const patchPositionAssignment = async (request, reply) => {
  const result = await patchDraftPositionAssignment(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    assignmentRowId: request.params.assignmentRowId,
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return success(reply, result, "انتساب پست در نسخه به‌روز شد");
};

export const endPositionAssignment = async (request, reply) => {
  const result = await endDraftPositionAssignment(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    assignmentRowId: request.params.assignmentRowId,
    actorUserId: actorUserId(request),
    endDate: request.body?.endDate ?? null,
  });
  return success(reply, result, "انتساب پست در نسخه خاتمه یافت");
};

export const createJobAssignment = async (request, reply) => {
  const result = await createDraftJobAssignment(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    employeeId: request.params.employeeId,
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return created(reply, result, "انتساب شغل در نسخه ثبت شد");
};

export const changeJobAssignment = async (request, reply) => {
  const result = await changeDraftJobAssignment(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    employeeId: request.params.employeeId,
    assignmentRowId: request.params.assignmentRowId,
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return created(reply, result, "انتساب شغل در نسخه به‌روز شد");
};

export const applyEmployeePlacement = async (request, reply) => {
  const result = await applyDraftEmployeePlacement(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    employeeId: request.params.employeeId,
    actorUserId: actorUserId(request),
    input: request.body,
  });
  return success(reply, result, "انتساب کارمند در نسخه ذخیره شد");
};