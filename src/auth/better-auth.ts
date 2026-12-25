import { MongoClient, ObjectId } from "mongodb";
import { env } from "../config/env";
import { hashPassword, verifyPassword } from "../utils/crypto";

const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

let mongoClient: MongoClient | null = null;

export function getBetterAuthMongoClient(): MongoClient | null {
  if (!env.mongoUri) return null;
  if (!mongoClient) mongoClient = new MongoClient(env.mongoUri);
  return mongoClient;
}

export async function createBetterAuth() {
  const [{ mongodbAdapter }, { betterAuth }, { jwt }] = await Promise.all([
    import("@better-auth/mongo-adapter"),
    import("better-auth"),
    import("better-auth/plugins"),
  ]);
  if (!env.mongoUri) {
    throw new Error("MONGODB_URI is required for Better Auth.");
  }
  if (!env.betterAuthSecret) {
    throw new Error("BETTER_AUTH_SECRET is required for Better Auth.");
  }

  const client = getBetterAuthMongoClient();
  if (!client) throw new Error("Could not create the MongoDB auth client.");
  const db = client.db("crimsoncare");

  return betterAuth({
    appName: "CrimsonCare",
    baseURL: env.betterAuthUrl,
    basePath: env.betterAuthBasePath,
    secret: env.betterAuthSecret,
    trustedOrigins: [env.clientOrigin, env.betterAuthUrl],
    database: mongodbAdapter(db, {
      client,
      transaction: true,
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
          issuer: env.betterAuthUrl,
          audience: env.betterAuthUrl,
          expirationTime: "15m",
          definePayload: ({ user }) => ({
            role: user.role,
            status: user.status,
            bloodGroup: user.bloodGroup,
            district: user.district,
            upazila: user.upazila,
          }),
        },
        jwks: {
          rotationInterval: 60 * 60,
          gracePeriod: 60,
        },
      }),
    ],
  });
}
