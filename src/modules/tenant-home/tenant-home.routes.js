import requireCompanyAdmin from "../../middleware/companyAdmin.js";
import * as controller from "./tenant-home.controller.js";

const companyParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
  },
};

export default async function tenantHomeRoutes(fastify) {
  fastify.get(
    "/home/overview",
    {
      schema: {
        params: companyParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            asOfDate: { type: "string", format: "date" },
          },
        },
      },
      preHandler: [fastify.authenticate, requireCompanyAdmin],
    },
    controller.overview,
  );
}