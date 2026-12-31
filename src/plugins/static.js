//static
import fp from "fastify-plugin";
import fastifyStatic from "@fastify/static";
import path from "path";

const isBlockedPrivateUploadPath = (urlPath) =>
  /^\/uploads\/users\/[^/]+\/media\//.test(urlPath) ||
  /^\/uploads\/users\/[^/]+\/resume\//.test(urlPath) ||
  /^\/uploads\/[^/]+\/resumes\//.test(urlPath);

export default fp(async function staticPlugin(fastify) {
  fastify.addHook("onRequest", async (request, reply) => {
    const pathname = request.url.split("?")[0];

    if (isBlockedPrivateUploadPath(pathname)) {
      return reply.code(404).send({
        success: false,
        message: "Not found",
      });
    }
  });

  await fastify.register(fastifyStatic, {
    root: path.join(process.cwd(), "uploads"),
    prefix: "/uploads/",
    setHeaders: (reply) => {
      reply.header(
        "Cross-Origin-Resource-Policy",
        "cross-origin"
      );
    },
  });
});