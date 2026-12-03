import { createError } from "../../errors/error.js";
import resolveCompanyAdminContext from "../competency-categories/companyContext.js";
import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import * as companyProfileController from "./companyProfile.controller.js";

const profileProperties = {
  name: {
    type: "string",
    minLength: 1,
    maxLength: 150,
    pattern: ".*\\S.*",
  },
  region: {
    type: "string",
    enum: ["IRAN", "INTERNATIONAL"],
  },
  industry: {
    type: "string",
    minLength: 1,
    maxLength: 150,
    pattern: ".*\\S.*",
  },
  subIndustry: {
    type: ["string", "null"],
    maxLength: 150,
    pattern: ".*\\S.*",
  },
  industryStrategicGoals: {
    type: ["string", "null"],
    maxLength: 10000,
  },
  industryMission: {
    type: ["string", "null"],
    maxLength: 10000,
  },
  industryKpi: {
    type: ["string", "null"],
    maxLength: 10000,
  },
  strategicGoals: {
    type: ["string", "null"],
    maxLength: 10000,
  },
  mission: {
    type: ["string", "null"],
    maxLength: 10000,
  },
  vision: {
    type: ["string", "null"],
    maxLength: 10000,
  },
  kpi: {
    type: ["string", "null"],
    maxLength: 10000,
  },
  description: {
    type: ["string", "null"],
    maxLength: 10000,
  },
};

const emptyQuerySchema = {
  type: "object",
  additionalProperties: false,
  properties: {},
};

const getProfileSchema = {
  querystring: emptyQuerySchema,
};

const updateProfileSchema = {
  querystring: emptyQuerySchema,
  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: profileProperties,
  },
};

const validateProfileRequest = async (request) => {
  const allowedBodyFields = new Set(Object.keys(profileProperties));
  const unexpectedBodyFields = Object.keys(request.body ?? {}).filter(
    (field) => !allowedBodyFields.has(field),
  );
  const unexpectedQueryFields = Object.keys(request.query ?? {});

  if (unexpectedBodyFields.length > 0 || unexpectedQueryFields.length > 0) {
    throw createError(
      "درخواست شامل فیلدهای غیرمجاز است",
      400,
      "INVALID_PROFILE_FIELD",
      {
        fields: [...unexpectedBodyFields, ...unexpectedQueryFields],
      },
    );
  }
};

export default async function companyProfileRoutes(fastify) {
  const tenantAuth = [fastify.authenticate, resolveCompanyAdminContext];
  const readAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.COMPANY_PROFILE_READ),
  ];
  const writeAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.COMPANY_PROFILE_WRITE),
  ];

  fastify.get(
    "/profile",
    {
      schema: getProfileSchema,
      preValidation: validateProfileRequest,
      preHandler: readAuth,
    },
    companyProfileController.getProfile,
  );

  fastify.patch(
    "/profile",
    {
      schema: updateProfileSchema,
      preValidation: validateProfileRequest,
      preHandler: writeAuth,
    },
    companyProfileController.updateProfile,
  );
}
