import { success } from "../../utils/response.js";
import {
  getPersonBasicProfile,
  removePersonResume,
  streamPersonResumeDownload,
  updatePersonBasicProfile,
  uploadPersonResume,
} from "./person-basic.service.js";

export const getBasic = async (request, reply) => {
  const result = await getPersonBasicProfile(
    request.server,
    request.auth.userId,
  );
  return success(reply, result, "اطلاعات پایه دریافت شد");
};

export const updateBasic = async (request, reply) => {
  const result = await updatePersonBasicProfile(
    request.server,
    request.auth.userId,
    request.body,
  );
  return success(reply, result, "اطلاعات پایه با موفقیت ویرایش شد");
};

export const downloadResume = async (request, reply) => {
  return streamPersonResumeDownload(
    request.server,
    request.auth.userId,
    reply,
  );
};

export const uploadResume = async (request, reply) => {
  const file = await request.file();
  const result = await uploadPersonResume(
    request.server,
    request.auth.userId,
    file,
  );
  return success(reply, result, "رزومه با موفقیت بارگذاری شد");
};

export const deleteResume = async (request, reply) => {
  const result = await removePersonResume(
    request.server,
    request.auth.userId,
  );
  return success(reply, result, "رزومه حذف شد");
};
