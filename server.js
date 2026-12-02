import "dotenv/config";

import app from "./src/app.js";

const start = async () => {
  try {
    await app.listen({
      port: process.env.PORT || 4000,
      host: "0.0.0.0",
    });
  } catch (error) {
    app.log.error(error);

    process.exit(1);
  }
};

start();
