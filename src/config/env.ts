import "dotenv/config";

export const env = {
  port: Number(process.env.PORT ?? 5000),
  nodeEnv: process.env.NODE_ENV ?? "development",
  mongoUri: process.env.MONGODB_URI,
  mongoDbName: process.env.MONGODB_DB_NAME?.trim() || "crimsoncare",
  clientOrigin: process.env.CLIENT_ORIGIN ?? "http://localhost:3000",
  jwtSecret: process.env.JWT_SECRET ?? "",
  jwtExpiresInSeconds: Number(process.env.JWT_EXPIRES_IN_SECONDS ?? 604800),
  aiApiKey: process.env.AI_API_KEY ?? "",
  aiApiUrl: process.env.AI_API_URL ?? "https://api.openai.com/v1/chat/completions",
  aiModel: process.env.AI_MODEL ?? "gpt-4o-mini",
  betterAuthUrl:
    process.env.BETTER_AUTH_URL ??
    `http://localhost:${Number(process.env.PORT ?? 5000)}`,
  betterAuthSecret: process.env.BETTER_AUTH_SECRET ?? "",
  betterAuthBasePath: process.env.BETTER_AUTH_BASE_PATH ?? "/api/auth/better",
};
