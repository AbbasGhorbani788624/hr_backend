import { created, success } from "../../utils/response.js";
import { listOrgStructureImportSources } from "./org-structure-version-import-source.service.js";
import { getOrgStructureImportCatalog } from "./org-structure-version-import-catalog.service.js";
import {
  applyOrgStructureDraftImport,
  previewOrgStructureDraftImport,
} from "./org-structure-version-import.service.js";

const actorUserId = (request) => request.auth.userId;

const versionParams = (request) => ({
  companyId: request.params.companyId,
  versionId: request.params.versionId,
});

export const importSources = async (request, reply) => {
  const result = await listOrgStructureImportSources(request.server.prisma, {
    ...versionParams(request),
    actorUserId: actorUserId(request),
  });
  return success(reply, result);
};

export const importCatalog = async (request, reply) => {
  const result = await getOrgStructureImportCatalog(request.server.prisma, {
    ...versionParams(request),
    actorUserId: actorUserId(request),
    source: request.query.source,
    sourceVersionId: request.query.sourceVersionId ?? null,
    captureAsOfDate: request.query.captureAsOfDate ?? null,
  });
  return success(reply, result);
};

export const importPreview = async (request, reply) => {
  const result = await previewOrgStructureDraftImport(request.server.prisma, {
    ...versionParams(request),
    actorUserId: actorUserId(request),
    selection: request.body,
  });
  return success(reply, result);
};

export const importApply = async (request, reply) => {
  const result = await applyOrgStructureDraftImport(request.server.prisma, {
    ...versionParams(request),
    actorUserId: actorUserId(request),
    selection: request.body,
  });
  return created(reply, result, "Import انتخابی به پیش‌نویس افزوده شد");
};