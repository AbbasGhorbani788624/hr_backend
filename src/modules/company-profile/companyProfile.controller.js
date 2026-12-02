import { success } from "../../utils/response.js";
import {
  getCompanyProfile,
  updateCompanyProfile,
} from "./companyProfile.service.js";

export const getProfile = async (request, reply) => {
  const profile = await getCompanyProfile(
    request.server,
    request.auth.userId,
    request.auth.companyId,
  );

  return success(reply, profile, "پروفایل شرکت دریافت شد");
};

export const updateProfile = async (request, reply) => {
  const profile = await updateCompanyProfile(
    request.server,
    request.auth.userId,
    request.auth.companyId,
    request.body,
  );

  return success(reply, profile, "پروفایل شرکت با موفقیت ویرایش شد");
};
