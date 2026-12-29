import pino from "pino";

/** Logger for setImmediate / worker jobs without an HTTP request context. */
export const backgroundLogger = pino({
  name: "background-jobs",
  level: process.env.LOG_LEVEL ?? "info",
});