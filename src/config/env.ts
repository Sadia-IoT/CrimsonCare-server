import "dotenv/config";

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

const port = Number(process.env.PORT ?? 5000);
const betterAuthUrl = trimTrailingSlash(
  process.env.BETTER_AUTH_URL ?? `http://localhost:${port}`,
);
const betterAuthBasePath = `/${(process.env.BETTER_AUTH_BASE_PATH ?? "/api/auth/better")
  .replace(/^\/+|\/+$/g, "")}`;

export const env = {
  port,
  nodeEnv: process.env.NODE_ENV ?? "development",
  mongoUri: process.env.MONGODB_URI,
  mongoDbName: process.env.MONGODB_DB_NAME?.trim() || "crimsoncare",
  clientOrigin: trimTrailingSlash(process.env.CLIENT_ORIGIN ?? "http://localhost:3000"),
  aiApiKey: process.env.AI_API_KEY ?? "",
  aiApiUrl: process.env.AI_API_URL ?? "https://api.openai.com/v1/chat/completions",
  aiModel: process.env.AI_MODEL ?? "gpt-4o-mini",
  betterAuthUrl,
  betterAuthSecret: process.env.BETTER_AUTH_SECRET ?? "",
  betterAuthBasePath,
  imgbbApiKey: process.env.IMGBB_API_KEY ?? "",
  imgbbApiUrl: process.env.IMGBB_API_URL ?? "https://api.imgbb.com/1/upload",
  sslcommerzStoreId: process.env.SSLCOMMERZ_STORE_ID ?? "",
  sslcommerzStorePassword: process.env.SSLCOMMERZ_STORE_PASSWORD ?? "",
  sslcommerzApiUrl:
    process.env.SSLCOMMERZ_API_URL ?? "https://sandbox.sslcommerz.com/gwprocess/v4/api.php",
  sslcommerzValidatorUrl:
    process.env.SSLCOMMERZ_VALIDATOR_URL ??
    "https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php",
};
