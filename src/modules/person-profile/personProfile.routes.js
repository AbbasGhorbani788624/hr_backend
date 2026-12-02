import personBasicRoutes from "./person-basic.routes.js";
import personCompetenciesRoutes from "./person-competencies.routes.js";
import personPerformanceRoutes from "./person-performance.routes.js";
import personPositionProfileRoutes from "./person-position-profile.routes.js";
import personJobProfileRoutes from "./person-job-profile.routes.js";

export default async function personProfileRoutes(fastify) {
  await fastify.register(personBasicRoutes);
  await fastify.register(personCompetenciesRoutes);
  await fastify.register(personPerformanceRoutes);
  await fastify.register(personJobProfileRoutes);
  await fastify.register(personPositionProfileRoutes);
}
