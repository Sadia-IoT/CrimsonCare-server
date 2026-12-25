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
  if (production && !process.env.CLIENT_ORIGIN?.trim()) {
    throw new Error("CLIENT_ORIGIN is required in production.");
  }
  if (production && !process.env.BETTER_AUTH_URL?.trim()) {
    throw new Error("BETTER_AUTH_URL is required in production.");
  }
  if (production && env.betterAuthSecret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be at least 32 characters in production.");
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
