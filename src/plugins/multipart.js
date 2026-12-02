// plugins/multipart
import fp from "fastify-plugin";
import multipart from "@fastify/multipart";

export default fp(async function multipartPlugin(fastify) {
  await fastify.register(multipart, {
    limits: {
      // Maximum possible file size: video
      fileSize: 30 * 1024 * 1024,

      // Maximum number of files per request
      files: 5,
    },
  });
});
