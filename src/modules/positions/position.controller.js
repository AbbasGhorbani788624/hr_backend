import { created, success } from "../../utils/response.js";
import {
  createPosition,
  deletePosition,
  listPositions,
  listPositionCompetencies,
  replacePositionCompetencies,
  updatePosition,
} from "./position.service.js";
import {
  getManagerialRelationHistoryForChild,
  listManagerialRelations,
  patchPositionRelation,
} from "./position-relation.service.js";
import {
  createPositionAuthority,
  createPositionCondition,
  createPositionResponsibility,
  deactivatePositionAuthority,
  deactivatePositionResponsibility,
  deletePositionCondition,
  listPositionAuthorities,
  listPositionConditions,
  listPositionResponsibilities,
  updatePositionAuthority,
  updatePositionCondition,
  updatePositionResponsibility,
} from "./position-facet.service.js";

export const listRelations = async (request, reply) => {
  const { childPositionId, asOfDate, includeHistory } = request.query ?? {};
  const result = await listManagerialRelations(request.server.prisma, request.auth.companyId, {
    childPositionId: childPositionId || null,
    asOfDate: asOfDate ? new Date(asOfDate) : new Date(),
    includeHistory: includeHistory === "true" || includeHistory === true,
  });
  return success(reply, result);
};

export const relationHistoryForPosition = async (request, reply) => {
  const result = await getManagerialRelationHistoryForChild(
    request.server.prisma,
    request.auth.companyId,
    request.params.id,
  );
  return success(reply, result);
};

export const patchRelation = async (request, reply) => {
  const result = await patchPositionRelation(request.server.prisma, {
    companyId: request.auth.companyId,
    relationId: request.params.relationId,
    input: request.body,
    userId: request.auth.userId,
    ipAddress: request.ip,
  });
  return success(reply, result, "رابطه پست به‌روزرسانی شد");
};

export const list = async (request, reply) => {
  const result = await listPositions(
    request.server,
    request.auth.companyId,
    request.query,
  );

  return reply.code(200).send({
    success: true,
    data: result.data,
    pagination: result.pagination,
  });
};

export const create = async (request, reply) => {
  const result = await createPosition(
    request.server,
    request.auth.companyId,
    request.body,
  );

  return created(reply, result, "پست سازمانی با موفقیت ایجاد شد");
};

export const update = async (request, reply) => {
  const result = await updatePosition(
    request.server,
    request.auth.companyId,
    request.params.id,
    request.body,
    { actorUserId: request.auth.userId },
  );

  return success(reply, result, "پست سازمانی با موفقیت ویرایش شد");
};

export const remove = async (request, reply) => {
  const result = await deletePosition(
    request.server,
    request.auth.companyId,
    request.params.id,
    { actorUserId: request.auth.userId },
  );

  return success(reply, result, "پست سازمانی به‌صورت دائمی حذف شد");
};

export const listCompetencies = async (request, reply) => {
  const result = await listPositionCompetencies(
    request.server,
    request.auth.companyId,
    request.params.id,
  );

  return success(reply, result, "شایستگی‌های پست دریافت شد");
};

export const updateCompetencies = async (request, reply) => {
  const result = await replacePositionCompetencies(
    request.server,
    request.auth.companyId,
    request.params.id,
    request.body,
    request.auth.userId,
  );

  return success(reply, result, "شایستگی‌های پست با موفقیت ویرایش شد");
};

const facetCtx = (request) => ({
  prisma: request.server.prisma,
  companyId: request.auth.companyId,
  positionId: request.params.id,
});

export const listResponsibilities = async (request, reply) => {
  const { prisma, companyId, positionId } = facetCtx(request);
  const result = await listPositionResponsibilities(prisma, companyId, positionId);
  return success(reply, result);
};

export const createResponsibility = async (request, reply) => {
  const { prisma, companyId, positionId } = facetCtx(request);
  const result = await createPositionResponsibility(
    prisma,
    companyId,
    positionId,
    request.body,
  );
  return created(reply, result, "مسئولیت پست ثبت شد");
};

export const patchResponsibility = async (request, reply) => {
  const { prisma, companyId, positionId } = facetCtx(request);
  const patch = request.body;
  const result =
    patch.status === "INACTIVE"
      ? await deactivatePositionResponsibility(
          prisma,
          companyId,
          positionId,
          request.params.responsibilityId,
          patch,
        )
      : await updatePositionResponsibility(
          prisma,
          companyId,
          positionId,
          request.params.responsibilityId,
          patch,
        );
  return success(reply, result, "مسئولیت پست به‌روزرسانی شد");
};

export const listAuthorities = async (request, reply) => {
  const { prisma, companyId, positionId } = facetCtx(request);
  const result = await listPositionAuthorities(prisma, companyId, positionId);
  return success(reply, result);
};

export const createAuthority = async (request, reply) => {
  const { prisma, companyId, positionId } = facetCtx(request);
  const result = await createPositionAuthority(
    prisma,
    companyId,
    positionId,
    request.body,
  );
  return created(reply, result, "اختیار پست ثبت شد");
};

export const patchAuthority = async (request, reply) => {
  const { prisma, companyId, positionId } = facetCtx(request);
  const patch = request.body;
  const result =
    patch.status === "INACTIVE"
      ? await deactivatePositionAuthority(
          prisma,
          companyId,
          positionId,
          request.params.authorityId,
          patch,
        )
      : await updatePositionAuthority(
          prisma,
          companyId,
          positionId,
          request.params.authorityId,
          patch,
        );
  return success(reply, result, "اختیار پست به‌روزرسانی شد");
};

export const listConditions = async (request, reply) => {
  const { prisma, companyId, positionId } = facetCtx(request);
  const result = await listPositionConditions(prisma, companyId, positionId);
  return success(reply, result);
};

export const createCondition = async (request, reply) => {
  const { prisma, companyId, positionId } = facetCtx(request);
  const result = await createPositionCondition(
    prisma,
    companyId,
    positionId,
    request.body,
  );
  return created(reply, result, "شرط احراز پست ثبت شد");
};

export const patchCondition = async (request, reply) => {
  const { prisma, companyId, positionId } = facetCtx(request);
  const result = await updatePositionCondition(
    prisma,
    companyId,
    positionId,
    request.params.conditionId,
    request.body,
  );
  return success(reply, result, "شرط احراز پست به‌روزرسانی شد");
};

export const removeCondition = async (request, reply) => {
  const { prisma, companyId, positionId } = facetCtx(request);
  const result = await deletePositionCondition(
    prisma,
    companyId,
    positionId,
    request.params.conditionId,
    request.body ?? {},
  );
  return success(reply, result, "شرط احراز پست حذف شد");
};
