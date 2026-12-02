import { created, success } from "../../utils/response.js";
import {
  changePersonJobAssignment,
  createPersonJobAssignment,
  getPersonJobProfile,
  updatePersonJobAssignment,
  updatePersonJobProfile,
} from "./person-job-profile.service.js";

export const getJobs = async (request, reply) => {
  const result = await getPersonJobProfile(
    request.server,
    request.auth.userId,
  );

  return success(reply, result, "اطلاعات سوابق شغلی دریافت شد");
};

export const createJobAssignment = async (request, reply) => {
  const result = await createPersonJobAssignment(
    request.server,
    request.auth.userId,
    request.body,
  );

  return created(reply, result, "سابقه شغلی با موفقیت ثبت شد");
};

export const updateJobAssignment = async (request, reply) => {
  const result = await updatePersonJobAssignment(
    request.server,
    request.auth.userId,
    request.params.assignmentId,
    request.body,
  );

  return success(reply, result, "سابقه شغلی با موفقیت ویرایش شد");
};

export const updateJobProfile = async (request, reply) => {
  const result = await updatePersonJobProfile(
    request.server,
    request.auth.userId,
    request.params.assignmentId,
    request.body,
  );

  return success(reply, result, "پروفایل شغل با موفقیت ویرایش شد");
};

export const changeJobAssignment = async (request, reply) => {
  const result = await changePersonJobAssignment(
    request.server,
    request.auth.userId,
    request.params.assignmentId,
    request.body,
  );

  return success(reply, result, "تغییر شغل با موفقیت ثبت شد");
};
