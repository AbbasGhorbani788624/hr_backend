import { success } from "../../utils/response.js";
import { resolveEmployeeProfile } from "../profile-resolution/profile-resolution.service.js";
import { resolvePositionEffectiveCompetencies } from "./competency-effective-resolution.service.js";

export const positionEffective = async (request, reply) => {
  const { companyId, positionId } = request.params;
  const asOfDate =
    request.query.asOfDate ?? new Date().toISOString().slice(0, 10);
  const data = await resolvePositionEffectiveCompetencies(request.server.prisma, {
    companyId,
    positionId,
    actorUserId: request.auth.userId,
    asOfDate,
  });
  return success(reply, data);
};

export const employeeEffective = async (request, reply) => {
  const { companyId, employeeId } = request.params;
  const asOfDate =
    request.query.asOfDate ?? new Date().toISOString().slice(0, 10);
  const resolved = await resolveEmployeeProfile(request.server.prisma, {
    companyId,
    employeeId,
    actorUserId: request.auth.userId,
    asOfDate,
  });
  return success(reply, {
    asOfDate,
    employeeId,
    context: resolved.context,
    competencies: resolved.competencies,
  });
};