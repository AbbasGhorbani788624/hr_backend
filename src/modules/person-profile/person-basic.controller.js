import { success } from "../../utils/response.js";
import {
  getPersonBasicProfile,
  updatePersonBasicProfile,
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
