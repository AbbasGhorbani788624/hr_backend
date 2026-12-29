import "dotenv/config";

import app from "./src/app.js";

const start = async () => {
  try {
    const port = Number(process.env.PORT) || 4000;
    await app.listen({
      port,
      host: "0.0.0.0",
    });
    if (process.env.LOG_LEVEL !== "silent") {
      console.log(`API listening on http://127.0.0.1:${port}`);
    }
  } catch (error) {
    app.log.error(error);

    process.exit(1);
  }
};

start();
