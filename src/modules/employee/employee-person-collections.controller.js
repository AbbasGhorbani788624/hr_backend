import { success } from "../../utils/response.js";
import {
  deleteEmployeePersonResume,
  downloadEmployeePersonResume,
  getEmployeePersonCollections,
  patchEmployeePersonCollections,
  uploadEmployeePersonResume,
} from "./employee-person-collections.service.js";

export const getPersonCollections = async (request, reply) => {
  const result = await getEmployeePersonCollections(request.server, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
  });
  return success(reply, result, "سوابق شخصی کارمند دریافت شد");
};

export const patchPersonCollections = async (request, reply) => {
  const result = await patchEmployeePersonCollections(request.server, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    input: request.body,
  });
  return success(reply, result, "سوابق شخصی کارمند ذخیره شد");
};

export const downloadPersonResume = async (request, reply) => {
  return downloadEmployeePersonResume(
    request.server,
    {
      userId: request.auth.userId,
      companyId: request.params.companyId,
      employeeId: request.params.employeeId,
    },
    reply,
  );
};

export const uploadPersonResume = async (request, reply) => {
  const file = await request.file();
  const result = await uploadEmployeePersonResume(request.server, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    file,
  });
  return success(reply, result, "رزومه بارگذاری شد");
};

export const deletePersonResume = async (request, reply) => {
  const result = await deleteEmployeePersonResume(request.server, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
  });
  return success(reply, result, "رزومه حذف شد");
};