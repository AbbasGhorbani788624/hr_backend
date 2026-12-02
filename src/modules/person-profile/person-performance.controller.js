import { success } from "../../utils/response.js";
import {
  getPersonPerformanceProfile,
  updatePersonPerformanceProfile,
} from "./person-performance.service.js";

export const getPerformance = async (request, reply) => {
  const result = await getPersonPerformanceProfile(
    request.server,
    request.auth.userId,
  );
  return success(reply, result, "اطلاعات عملکرد دریافت شد");
};

export const updatePerformance = async (request, reply) => {
  const result = await updatePersonPerformanceProfile(
    request.server,
    request.auth.userId,
    request.body,
  );
  return success(reply, result, "اطلاعات عملکرد با موفقیت ویرایش شد");
};
