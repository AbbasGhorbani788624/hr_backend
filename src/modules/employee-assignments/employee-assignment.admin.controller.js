import { created, success } from "../../utils/response.js";
import {
  changeAdminJobAssignment,
  createAdminJobAssignment,
  listAdminJobAssignments,
  jobProficiencyLevels,
} from "./admin-job-assignment.service.js";
import {
  createAdminPositionAssignment,
  endAdminPositionAssignment,
  listAdminPositionAssignments,
  patchAdminPositionAssignment,
} from "./admin-position-assignment.service.js";
import {
  endAdminJobAssignment,
  patchAdminJobAssignment,
} from "./admin-job-assignment.service.js";

export const listPositionAssignments = async (request, reply) => {
  const result = await listAdminPositionAssignments(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
  });
  return success(reply, result);
};

export const createPositionAssignment = async (request, reply) => {
  const result = await createAdminPositionAssignment(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    input: request.body,
    ipAddress: request.ip,
  });
  return created(reply, result, "انتساب پست برای کارمند ثبت شد");
};

export const listJobAssignments = async (request, reply) => {
  const result = await listAdminJobAssignments(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
  });
  return success(reply, result);
};

export const createJobAssignment = async (request, reply) => {
  const result = await createAdminJobAssignment(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    input: request.body,
    ipAddress: request.ip,
  });
  return created(reply, result, "سابقه شغلی کارمند ثبت شد");
};

export const patchPositionAssignment = async (request, reply) => {
  const result = await patchAdminPositionAssignment(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    assignmentId: request.params.assignmentId,
    input: request.body,
    ipAddress: request.ip,
  });
  return success(reply, result, "انتساب پست به‌روزرسانی شد");
};

export const endPositionAssignment = async (request, reply) => {
  const result = await endAdminPositionAssignment(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    assignmentId: request.params.assignmentId,
    input: request.body ?? {},
    ipAddress: request.ip,
  });
  return success(reply, result, "انتساب پست خاتمه یافت");
};

export const patchJobAssignment = async (request, reply) => {
  const result = await patchAdminJobAssignment(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    assignmentId: request.params.assignmentId,
    input: request.body,
    ipAddress: request.ip,
  });
  return success(reply, result, "سابقه شغلی به‌روزرسانی شد");
};

export const endJobAssignment = async (request, reply) => {
  const result = await endAdminJobAssignment(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    assignmentId: request.params.assignmentId,
    input: request.body ?? {},
    ipAddress: request.ip,
  });
  return success(reply, result, "سابقه شغلی پایان یافت");
};

export const changeJobAssignment = async (request, reply) => {
  const result = await changeAdminJobAssignment(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    assignmentId: request.params.assignmentId,
    input: request.body,
    ipAddress: request.ip,
  });
  return created(reply, result, "تغییر شغل کارمند ثبت شد");
};

export const jobProficiencyEnum = jobProficiencyLevels;