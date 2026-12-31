import { created, success } from "../../utils/response.js";
import {
  createOrgStructureVersionFromBase,
  createOrgStructureVersionFromBlank,
  createOrgStructureVersionFromLive,
  getOrgStructureVersion,
  getOrgStructureVersionContent,
  listOrgStructureVersions,
} from "./org-structure-version.service.js";
import {
  approveOrgStructureVersion,
  getOrgStructureVersionStatusHistory,
  publishOrgStructureVersion,
  returnOrgStructureVersionForCorrection,
} from "./org-structure-version-workflow.service.js";
import { compareOrgStructureVersions } from "./org-structure-version-compare.service.js";
import { getOrgStructureVersionRestorePreview } from "./org-structure-version-restore-preview.service.js";
import {
  getOrgStructureActivatePreflight,
  getOrgStructurePublishPreflight,
} from "./org-structure-version-publish-preflight.service.js";
import {
  activateOrgStructureVersionOperational,
  reapplyOrgStructureVersionOperational,
} from "./org-structure-version-activate.service.js";
import { listCompanyOperationalActivationHistory } from "./org-structure-operational-activation-history.service.js";
import {
  assertOrgStructureVersionRead,
  resolveOrgStructureVersionWorkflowCapabilities,
} from "./org-structure-version.authorization.js";

const actorUserId = (request) => request.auth.userId;

export const workflowCapabilities = async (request, reply) => {
  const { companyId } = request.params;
  const userId = actorUserId(request);
  await assertOrgStructureVersionRead(request.server.prisma, userId, companyId);
  const caps = await resolveOrgStructureVersionWorkflowCapabilities(
    request.server.prisma,
    userId,
    companyId,
  );
  return success(reply, caps);
};

export const list = async (request, reply) => {
  const { page, pageSize, search, status, companyRole } = request.query ?? {};
  const result = await listOrgStructureVersions(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: actorUserId(request),
    page,
    pageSize,
    search,
    status,
    companyRole,
  });
  return success(reply, result);
};

export const get = async (request, reply) => {
  const result = await getOrgStructureVersion(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result);
};

export const getContent = async (request, reply) => {
  const result = await getOrgStructureVersionContent(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result);
};

export const createFromLive = async (request, reply) => {
  const result = await createOrgStructureVersionFromLive(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: actorUserId(request),
    ...request.body,
  });
  return created(reply, result, "نسخه ساختار از وضعیت جاری ثبت شد");
};

export const createFromBlank = async (request, reply) => {
  const result = await createOrgStructureVersionFromBlank(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: actorUserId(request),
    ...request.body,
  });
  return created(reply, result, "نسخه پیشنهادی خالی ایجاد شد");
};

export const createFromBase = async (request, reply) => {
  const result = await createOrgStructureVersionFromBase(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: actorUserId(request),
    baseVersionId: request.params.baseVersionId,
    ...request.body,
  });
  return created(reply, result, "نسخه جدید از روی نسخه مبنا ثبت شد");
};

export const approve = async (request, reply) => {
  const result = await approveOrgStructureVersion(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    actorUserId: actorUserId(request),
    ...request.body,
  });
  return success(reply, result, "نسخه ساختار تصویب شد");
};

export const returnForCorrection = async (request, reply) => {
  const result = await returnOrgStructureVersionForCorrection(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    actorUserId: actorUserId(request),
    correctionReason: request.body?.correctionReason,
  });
  return success(reply, result, "نسخه برای اصلاح بازگردانده شد");
};

export const publish = async (request, reply) => {
  const result = await publishOrgStructureVersion(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result, "نسخه ساختار رسماً منتشر شد");
};

export const activateOperational = async (request, reply) => {
  const result = await activateOrgStructureVersionOperational(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    actorUserId: actorUserId(request),
    activationSource: "API",
    forceReapply: false,
  });
  return success(reply, result, "نسخه روی ساختار عملیاتی اعمال شد");
};

export const reapplyOperational = async (request, reply) => {
  const result = await reapplyOrgStructureVersionOperational(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    actorUserId: actorUserId(request),
    activationSource: "API_REAPPLY",
  });
  return success(reply, result, "Snapshot نسخه عملیاتی دوباره اعمال شد");
};

export const operationalActivationHistory = async (request, reply) => {
  const { companyId } = request.params;
  const userId = actorUserId(request);
  await assertOrgStructureVersionRead(request.server.prisma, userId, companyId);
  const result = await listCompanyOperationalActivationHistory(request.server.prisma, {
    companyId,
  });
  return success(reply, { items: result });
};

export const statusHistory = async (request, reply) => {
  const result = await getOrgStructureVersionStatusHistory(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    actorUserId: actorUserId(request),
  });
  return success(reply, { items: result });
};

export const compare = async (request, reply) => {
  const result = await compareOrgStructureVersions(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: actorUserId(request),
    leftVersionId: request.query.leftVersionId,
    rightVersionId: request.query.rightVersionId,
  });
  return success(reply, result);
};

export const restorePreview = async (request, reply) => {
  const result = await getOrgStructureVersionRestorePreview(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result);
};

export const publishPreflight = async (request, reply) => {
  const result = await getOrgStructurePublishPreflight(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result);
};

export const activatePreflight = async (request, reply) => {
  const result = await getOrgStructureActivatePreflight(request.server.prisma, {
    companyId: request.params.companyId,
    versionId: request.params.versionId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result);
};