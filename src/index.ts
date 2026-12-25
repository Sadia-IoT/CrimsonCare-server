import { app, initializeBetterAuth } from "./app";
import { connectDatabase, isDatabaseConnected } from "./config/database";
import { env } from "./config/env";

async function startServer(): Promise<void> {
  const production = env.nodeEnv === "production";
  if (production && !env.mongoUri) {
    throw new Error("MONGODB_URI is required in production.");
  }
  if (production && !process.env.MONGODB_DB_NAME?.trim()) {
    throw new Error("MONGODB_DB_NAME must explicitly select the production database.");
  }
  if (production && !env.betterAuthSecret) {
    throw new Error("BETTER_AUTH_SECRET is required in production.");
  }

  await connectDatabase();
  if (env.mongoUri && !isDatabaseConnected()) {
    throw new Error("The configured MongoDB database did not connect.");
  }
  if (env.mongoUri && env.betterAuthSecret) {
    await initializeBetterAuth();
  }

  app.listen(env.port, () => {
    console.log(`CrimsonCare server listening on http://localhost:${env.port}`);
  });
}

void startServer().catch((error: unknown) => {
  const category = error instanceof Error ? error.name : "UnknownError";
  console.error(
    `CrimsonCare startup failed (${category}); verify database and authentication configuration.`,
  );
  process.exitCode = 1;
});
