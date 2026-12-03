import { created, success } from "../../utils/response.js";
import {
  approveGoalDefinition,
  createGoalAlignment,
  createGoalDefinition,
  deleteGoalAlignment,
  deleteGoalDefinition,
  getGoalDefinition,
  linkOperationalGoalToDefinition,
  listAlignmentsForDefinition,
  listGoalDefinitions,
  updateGoalDefinition,
} from "./goal-definition.service.js";

const actorUserId = (request) => request.auth.userId;

export const listByProfile = async (request, reply) => {
  const result = await listGoalDefinitions(request.server.prisma, {
    companyId: request.params.companyId,
    profileId: request.params.profileId,
    actorUserId: actorUserId(request),
  });

  return reply.code(200).send({ success: true, data: result });
};

export const create = async (request, reply) => {
  const result = await createGoalDefinition(request.server.prisma, {
    ...request.body,
    companyId: request.params.companyId,
    profileId: request.params.profileId,
    createdById: request.auth.userId,
    actorUserId: actorUserId(request),
  });

  return created(reply, result, "تعریف هدف با موفقیت ایجاد شد");
};

export const get = async (request, reply) => {
  const result = await getGoalDefinition(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.id,
    actorUserId: actorUserId(request),
  });

  return success(reply, result);
};

export const patch = async (request, reply) => {
  const result = await updateGoalDefinition(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.id,
    patch: request.body,
    actorUserId: actorUserId(request),
  });

  return success(reply, result, "تعریف هدف با موفقیت ویرایش شد");
};

export const remove = async (request, reply) => {
  const result = await deleteGoalDefinition(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.id,
    actorUserId: actorUserId(request),
  });

  return success(reply, result, "تعریف هدف حذف شد");
};

export const approve = async (request, reply) => {
  const result = await approveGoalDefinition(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.id,
    approvedById: request.auth.userId,
    actorUserId: actorUserId(request),
  });

  return success(reply, result, "تعریف هدف تأیید شد");
};

export const listAlignments = async (request, reply) => {
  const result = await listAlignmentsForDefinition(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.id,
    actorUserId: actorUserId(request),
  });

  return success(reply, result);
};

export const createAlignment = async (request, reply) => {
  const result = await createGoalAlignment(request.server.prisma, {
    ...request.body,
    companyId: request.params.companyId,
    createdById: request.auth.userId,
    actorUserId: actorUserId(request),
  });

  return created(reply, result, "ارتباط هدف ایجاد شد");
};

export const removeAlignment = async (request, reply) => {
  const result = await deleteGoalAlignment(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.id,
    actorUserId: actorUserId(request),
  });

  return success(reply, result, "ارتباط هدف حذف شد");
};

export const linkOperationalGoal = async (request, reply) => {
  const result = await linkOperationalGoalToDefinition(request.server.prisma, {
    companyId: request.params.companyId,
    performanceGoalId: request.params.id,
    goalDefinitionId: request.body.goalDefinitionId ?? null,
    actorUserId: actorUserId(request),
  });

  return success(reply, result, "هدف عملکردی به تعریف متصل شد");
};