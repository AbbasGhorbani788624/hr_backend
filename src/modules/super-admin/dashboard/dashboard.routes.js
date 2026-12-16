import requireSuperAdmin from "../security/access.js";
import * as dashboardController from "./dashboard.controller.js";

export default async function dashboardRoutes(fastify) {
  fastify.get(
    "/dashboard/overview",
    {
      preHandler: [fastify.authenticate, requireSuperAdmin],
    },
    dashboardController.overview,
  );
}
