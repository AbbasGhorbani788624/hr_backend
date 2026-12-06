import { success } from "../../utils/response.js";
import { getOrgStructureOverview } from "./org-structure.service.js";

export const overview = async (request, reply) => {
  const result = await getOrgStructureOverview(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: request.auth.userId,
    asOfDate: request.query.asOfDate,
  });
  return success(reply, result);
};