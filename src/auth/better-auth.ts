import { MongoClient, ObjectId, type Db } from "mongodb";
import { env } from "../config/env";
import { hashPassword, verifyPassword } from "../utils/crypto";

const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

let mongoClient: MongoClient | null = null;
let initialized = false;

export function getBetterAuthMongoClient(): MongoClient | null {
  if (!env.mongoUri) return null;
  if (!mongoClient) mongoClient = new MongoClient(env.mongoUri);
  return mongoClient;
}

export function isBetterAuthInitialized(): boolean {
  return initialized;
}

export function markBetterAuthInitialized(): void {
  initialized = true;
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
} = {}) {
  const [{ mongodbAdapter }, { betterAuth }, { jwt }] = await Promise.all([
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

  return betterAuth({
    appName: "CrimsonCare",
    baseURL,
    basePath,
    secret,
    trustedOrigins: options.trustedOrigins ?? [env.clientOrigin, baseURL],
    database: mongodbAdapter(db, {
      client,
      transaction: options.transaction ?? true,
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      password: {
        hash: hashPassword,
        verify: ({ hash, password }) => verifyPassword(password, hash),
      },
    },
    user: {
      modelName: "users",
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
          type: [...bloodGroups],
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
