import fp from "fastify-plugin";
import jwt from "@fastify/jwt";

export default fp(async function jwtPlugin(fastify) {
  const secret = process.env.ACCESS_TOKEN_SECRET_KEY;

  if (!secret || secret.length < 32) {
    throw new Error("ACCESS_TOKEN_SECRET_KEY must be at least 32 characters");
  }

  await fastify.register(jwt, {
    secret,
    cookie: {
      cookieName: "access_token",
      signed: false,
    },
    sign: {
      expiresIn: "15m",
    },
  });
});
