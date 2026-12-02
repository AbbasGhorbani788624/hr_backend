import { created, success } from "../../utils/response.js";
import {
  createPersonPositionAssignment,
  getPersonPositionProfile,
  updatePersonPositionAssignment,
  updatePersonPositionProfile,
} from "./person-position-profile.service.js";

export const getPositions = async (request, reply) => {
  const result = await getPersonPositionProfile(
    request.server,
    request.auth.userId,
  );

  return success(reply, result, "اطلاعات پست‌های پروفایل دریافت شد");
};

export const createPositionAssignment = async (request, reply) => {
  const result = await createPersonPositionAssignment(
    request.server,
    request.auth.userId,
    request.body,
  );

  return created(reply, result, "انتساب پست با موفقیت ثبت شد");
};

export const updatePositionAssignment = async (request, reply) => {
  const result = await updatePersonPositionAssignment(
    request.server,
    request.auth.userId,
    request.params.assignmentId,
    request.body,
  );

  return success(reply, result, "انتساب پست با موفقیت ویرایش شد");
};

export const updatePositionProfile = async (request, reply) => {
  const result = await updatePersonPositionProfile(
    request.server,
    request.auth.userId,
    request.params.assignmentId,
    request.body,
  );

  return success(reply, result, "پروفایل پست با موفقیت ویرایش شد");
};
