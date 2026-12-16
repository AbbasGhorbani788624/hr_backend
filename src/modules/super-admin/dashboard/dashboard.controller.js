import { success } from "../../../utils/response.js";
import { getDashboardOverview } from "./dashboard.service.js";

export const overview = async (request, reply) => {
  const result = await getDashboardOverview(request.server.prisma);
  return success(reply, result, "آمار سامانه دریافت شد");
};
