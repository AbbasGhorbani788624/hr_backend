import { success } from "../../utils/response.js";
import {
  cancelPositionAssignment,
  correctPositionAssignment,
  deletePositionAssignment,
  patchAssignmentWorkDepartment,
} from "./position-assignment.service.js";

export const correct = async (request, reply) => {
  const result = await correctPositionAssignment(request.server, {
    userId: request.auth.userId,
    companyId: request.auth.companyId,
    assignmentId: request.params.assignmentId,
    positionId: request.body.positionId,
    reason: request.body.reason.trim(),
    ipAddress: request.ip,
  });

  return success(reply, result, "اصلاح انتساب پست با موفقیت ثبت شد");
};

export const cancel = async (request, reply) => {
  const result = await cancelPositionAssignment(request.server, {
    userId: request.auth.userId,
    companyId: request.auth.companyId,
    assignmentId: request.params.assignmentId,
    reason: request.body.reason.trim(),
    ipAddress: request.ip,
  });

  return success(reply, result, "لغو انتساب پست با موفقیت ثبت شد");
};

export const patchWorkDepartment = async (request, reply) => {
  const body = request.body;
  const workDepartmentId = Object.prototype.hasOwnProperty.call(
    body,
    "workDepartmentId",
  )
    ? body.workDepartmentId
    : undefined;

  const result = await patchAssignmentWorkDepartment(request.server, {
    userId: request.auth.userId,
    companyId: request.auth.companyId,
    assignmentId: request.params.assignmentId,
    workDepartmentId: workDepartmentId ?? null,
    ipAddress: request.ip,
  });

  return success(reply, result, "واحد سازمانی انتساب به‌روزرسانی شد");
};

export const remove = async (request, reply) => {
  const result = await deletePositionAssignment(request.server, {
    userId: request.auth.userId,
    companyId: request.auth.companyId,
    assignmentId: request.params.assignmentId,
    reason: request.body.reason.trim(),
    ipAddress: request.ip,
  });

  return success(reply, result, "انتساب پست از پروفایل فعال حذف شد");
};
