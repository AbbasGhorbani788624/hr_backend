import { success } from "../../utils/response.js";
import {
  getPersonCompetenciesProfile,
  updatePersonCompetenciesProfile,
} from "./person-competencies.service.js";

export const getCompetencies = async (request, reply) => {
  const result = await getPersonCompetenciesProfile(
    request.server,
    request.auth.userId,
  );
  return success(reply, result, "اطلاعات شایستگی دریافت شد");
};

export const updateCompetencies = async (request, reply) => {
  const result = await updatePersonCompetenciesProfile(
    request.server,
    request.auth.userId,
    request.body,
  );
  return success(reply, result, "اطلاعات شایستگی با موفقیت ویرایش شد");
};
