import { ObjectId, type Db, type MongoClient } from "mongodb";
import { hashPassword, verifyPassword } from "../../utils/crypto";

const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

interface BetterAuthSpikeOptions {
  db: Db;
  client: MongoClient;
  baseURL: string;
  secret: string;
  rotationInterval?: number;
}

export async function createBetterAuthSpike(options: BetterAuthSpikeOptions) {
  const [{ mongodbAdapter }, { betterAuth }, { jwt }] = await Promise.all([
    import("@better-auth/mongo-adapter"),
    import("better-auth"),
    import("better-auth/plugins"),
  ]);
  return betterAuth({
    appName: "CrimsonCare Auth Compatibility Spike",
    baseURL: options.baseURL,
    secret: options.secret,
    trustedOrigins: [options.baseURL],
    database: mongodbAdapter(options.db, {
      client: options.client,
      transaction: false,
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
      modelName: "user",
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
          issuer: options.baseURL,
          audience: options.baseURL,
          expirationTime: "5s",
          definePayload: ({ user }) => ({
            role: user.role,
            status: user.status,
          }),
        },
        jwks: {
          rotationInterval: options.rotationInterval ?? 60 * 60,
          gracePeriod: 60,
        },
      }),
    ],
  });
}
