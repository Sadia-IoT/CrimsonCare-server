import { MongoClient, ObjectId, type Db } from "mongodb";
import { env } from "../config/env";
import { hashPassword, verifyPassword } from "../utils/crypto";
import { resolveBangladeshLocation } from "../services/locations.service";
import { AppError } from "../utils/app-error";
import { BLOOD_GROUPS, enumValue, validImageBBUrl } from "../utils/validation";

let mongoClient: MongoClient | null = null;
let initialized = false;
let authInstance: Awaited<ReturnType<typeof createBetterAuth>> | null = null;

export function getBetterAuthMongoClient(): MongoClient | null {
  if (!env.mongoUri) return null;
  if (!mongoClient) mongoClient = new MongoClient(env.mongoUri);
  return mongoClient;
}

export function isBetterAuthInitialized(): boolean {
  return initialized;
}

export function getBetterAuthInstance(): Awaited<ReturnType<typeof createBetterAuth>> | null {
  return authInstance;
}

export function markBetterAuthInitialized(
  auth: Awaited<ReturnType<typeof createBetterAuth>>,
): void {
  authInstance = auth;
  initialized = true;
}

export async function closeBetterAuthMongoClient(): Promise<void> {
  if (mongoClient) {
    await mongoClient.close();
    mongoClient = null;
  }
}

export async function createBetterAuth(options: {
  client?: MongoClient;
  db?: Db;
  databaseName?: string;
  baseURL?: string;
  basePath?: string;
  secret?: string;
  trustedOrigins?: string[];
  transaction?: boolean;
  jwtExpirationTime?: string;
  jwksRotationInterval?: number;
  jwksGracePeriod?: number;
  production?: boolean;
} = {}) {
  const [{ mongodbAdapter }, { betterAuth, APIError }, { jwt }] = await Promise.all([
    import("@better-auth/mongo-adapter"),
    import("better-auth"),
    import("better-auth/plugins"),
  ]);
  if (!options.client && !env.mongoUri) {
    throw new Error("MONGODB_URI is required for Better Auth.");
  }
  const secret = options.secret ?? env.betterAuthSecret;
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET is required for Better Auth.");
  }

  const client = options.client ?? getBetterAuthMongoClient();
  if (!client) throw new Error("Could not create the MongoDB auth client.");
  const db = options.db ?? client.db(options.databaseName ?? env.mongoDbName);
  const baseURL = options.baseURL ?? env.betterAuthUrl;
  const basePath = options.basePath ?? env.betterAuthBasePath;
  const production = options.production ?? env.nodeEnv === "production";

  function badRequest(message: string) {
    return new APIError("BAD_REQUEST", { message });
  }

  function validationError(error: unknown, fallback: string) {
    return badRequest(error instanceof AppError ? error.message : fallback);
  }

  return betterAuth({
    appName: "CrimsonCare",
    baseURL,
    basePath,
    secret,
    trustedOrigins: options.trustedOrigins ?? [env.clientOrigin, baseURL],
    advanced: {
      useSecureCookies: production,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: production ? "none" : "lax",
        secure: production,
        path: "/",
      },
    },
    database: mongodbAdapter(db, {
      client,
      transaction: options.transaction ?? true,
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      password: {
        hash: hashPassword,
        verify: ({ hash, password }) => verifyPassword(password, hash),
      },
    },
    user: {
      modelName: "users",
      changeEmail: {
        enabled: false,
      },
      additionalFields: {
        role: {
          type: ["admin", "donor", "volunteer"],
          required: true,
          defaultValue: "donor",
          input: false,
        },
        status: {
          type: ["active", "blocked"],
          required: true,
          defaultValue: "active",
          input: false,
        },
        bloodGroup: {
          type: [...BLOOD_GROUPS],
          required: true,
        },
        district: {
          type: "string",
          required: true,
        },
        upazila: {
          type: "string",
          required: true,
        },
        legacyRefId: {
          type: "string",
          required: true,
          input: false,
          unique: true,
          defaultValue: () => new ObjectId().toHexString(),
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const name = typeof user.name === "string" ? user.name.trim() : "";
            if (name.length === 0 || name.length > 100) {
              throw badRequest("Name must contain between 1 and 100 characters.");
            }

            const image = typeof user.image === "string" ? user.image.trim() : "";
            if (!image) {
              throw badRequest("Avatar image is required.");
            }
            let normalizedImage: string;
            try {
              normalizedImage = validImageBBUrl(image);
            } catch (error) {
              throw validationError(error, "Avatar image URL is invalid.");
            }

            let bloodGroup: string;
            try {
              bloodGroup = enumValue(user.bloodGroup, "bloodGroup", BLOOD_GROUPS);
            } catch (error) {
              throw validationError(error, "Blood group is invalid.");
            }

            let location: { district: string; upazila: string };
            try {
              location = resolveBangladeshLocation(
                typeof user.district === "string" ? user.district : "",
                typeof user.upazila === "string" ? user.upazila : "",
              );
            } catch (error) {
              throw validationError(
                error,
                "Select a valid Bangladesh district and upazila combination.",
              );
            }

            return {
              data: {
                ...user,
                name,
                email:
                  typeof user.email === "string" ? user.email.trim().toLowerCase() : user.email,
                image: normalizedImage,
                // Role and status are always server-controlled on registration.
                role: "donor",
                status: "active",
                bloodGroup,
                district: location.district,
                upazila: location.upazila,
              },
            };
          },
        },
      },
      session: {
        create: {
          before: async (session, context) => {
            // Use the internal adapter so the lookup participates in the same
            // database transaction as the session insert during sign-up.
            const user = context
              ? await context.context.internalAdapter.findUserById(session.userId)
              : null;
            if (!user) {
              throw new APIError("UNAUTHORIZED", { message: "The account no longer exists." });
            }
            const status = (user as { status?: unknown }).status;
            if (status !== "active") {
              throw new APIError("FORBIDDEN", { message: "This account is blocked." });
            }
          },
        },
      },
    },
    plugins: [
      jwt({
        jwt: {
          issuer: baseURL,
          audience: baseURL,
          expirationTime: options.jwtExpirationTime ?? "15m",
          definePayload: ({ user }) => ({
            role: user.role,
            status: user.status,
            bloodGroup: user.bloodGroup,
            district: user.district,
            upazila: user.upazila,
          }),
        },
        jwks: {
          rotationInterval: options.jwksRotationInterval ?? 60 * 60,
          gracePeriod: options.jwksGracePeriod ?? 60,
        },
      }),
    ],
  });
}
