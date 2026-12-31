import { success } from "../../utils/response.js";
import { getTenantHomeOverview } from "./tenant-home.service.js";

export const overview = async (request, reply) => {
  const asOfDate = request.query.asOfDate
    ? new Date(`${request.query.asOfDate}T00:00:00.000Z`)
    : new Date();

  const data = await getTenantHomeOverview(request.server.prisma, {
    companyId: request.params.companyId,
    userId: request.auth.userId,
    asOfDate,
  });

  return success(reply, data, "خلاصه خانه آماده شد");
};