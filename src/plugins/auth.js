import fp from "fastify-plugin";
import authenticate from "../middleware/auth.js";

export default fp(async function authPlugin(fastify) {
  fastify.decorate("authenticate", authenticate);
});
