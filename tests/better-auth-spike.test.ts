import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { MongoClient, type Db } from "mongodb";
import { toNodeHandler } from "better-auth/node";
import { createAuthClient } from "better-auth/client";
import { jwtClient } from "better-auth/client/plugins";
import { createBetterAuth } from "../src/auth/better-auth";
import { hashPassword } from "../src/utils/crypto";

const userPassword = "legacy-password-for-spike";

let memoryServer: MongoMemoryReplSet;
let client: MongoClient;
let db: Db;
let httpServer: Server;
let baseURL = "";
let databaseName = "";
let auth: Awaited<ReturnType<typeof createBetterAuth>>;
let authClient: ReturnType<typeof createSpikeClient>;
let jwks: ReturnType<typeof createRemoteJWKSet>;

function createSpikeClient(url: string) {
  return createAuthClient({
    baseURL: url,
    plugins: [jwtClient()],
  });
}

before(async () => {
  databaseName = `crimsoncare_auth_test_${process.pid}_${Date.now()}`;
  memoryServer = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    instance: { dbName: databaseName },
  });
  client = new MongoClient(memoryServer.getUri());
  await client.connect();
  db = client.db(databaseName);

  let handler: ReturnType<typeof toNodeHandler> | undefined;
  httpServer = createServer((request, response) => {
    if (!handler) {
      response.writeHead(503).end();
      return;
    }
    void handler(request, response);
  });
  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(0, "127.0.0.1", resolve);
  });
  const address = httpServer.address();
  if (!address || typeof address === "string") {
    throw new Error("The auth spike HTTP server did not start.");
  }

  baseURL = `http://127.0.0.1:${address.port}`;
  auth = await createBetterAuth({
    db,
    client,
    databaseName,
    baseURL,
    basePath: "/api/auth/better",
    secret: "isolated-test-secret-only-not-for-any-environment",
    trustedOrigins: [baseURL],
    transaction: true,
    jwtExpirationTime: "5s",
    jwksRotationInterval: 1,
  });
  handler = toNodeHandler(auth);
  authClient = createSpikeClient(`${baseURL}/api/auth/better`);
  jwks = createRemoteJWKSet(new URL(`${baseURL}/api/auth/better/jwks`), {
    cooldownDuration: 0,
    cacheMaxAge: 1000,
  });
});

after(async () => {
  if (httpServer?.listening) {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((error) => (error ? reject(error) : resolve()));
    });
  }
  if (client) await client.close();
  if (memoryServer) await memoryServer.stop();
});

async function postJson(
  path: string,
  body: unknown,
  cookie?: string,
): Promise<{ response: Response; data: Record<string, unknown> }> {
  const response = await fetch(`${baseURL}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: baseURL,
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as Record<string, unknown>;
  return { response, data };
}

function responseCookie(response: Response): string {
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie, "Expected Better Auth to set a session cookie.");
  return setCookie
    .split(/,\s*(?=[^;,]+=)/)
    .map((cookie) => cookie.split(";")[0]!)
    .join("; ");
}

async function waitForNextRotation(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 1200));
}

test("Better Auth creates isolated MongoDB collections and expected schemas", async () => {
  const response = await postJson("/api/auth/better/sign-up/email", {
    name: "Spike User",
    email: "spike-user@example.test",
    password: userPassword,
    image: "https://i.ibb.co/test/avatar.png",
    bloodGroup: "O+",
    district: "Dhaka",
    upazila: "Savar",
  });
  assert.equal(
    response.response.status,
    200,
    JSON.stringify({ code: response.data.code, message: response.data.message }),
  );
  const user = await db.collection("users").findOne({
    email: "spike-user@example.test",
  });
  assert.ok(user);
  const userId = user._id.toHexString();
  assert.equal(user.name, "Spike User");
  assert.equal(user.role, "donor");
  assert.equal(user.status, "active");
  assert.equal(user.bloodGroup, "O+");
  assert.equal(user.district, "Dhaka");
  assert.equal(user.upazila, "Savar");
  assert.match(user.legacyRefId, /^[0-9a-f]{24}$/);
  assert.equal("passwordHash" in user, false);
  for (const field of [
    "_id",
    "name",
    "email",
    "emailVerified",
    "createdAt",
    "updatedAt",
    "role",
    "status",
    "bloodGroup",
    "district",
    "upazila",
    "legacyRefId",
  ]) {
    assert.ok(field in user, `Expected user schema field ${field}.`);
  }

  const account = await db.collection("account").findOne({
    accountId: userId,
    providerId: "credential",
  });
  assert.ok(
    account,
    JSON.stringify(
      await db
        .collection("account")
        .find({})
        .project({ password: 0, accessToken: 0, refreshToken: 0, idToken: 0 })
        .toArray(),
    ),
  );
  assert.equal(account.accountId, userId);
  assert.equal(String(account.userId), userId);
  assert.match(account.password, /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);
  for (const field of [
    "_id",
    "accountId",
    "providerId",
    "userId",
    "createdAt",
    "updatedAt",
    "password",
  ]) {
    assert.ok(field in account, `Expected account schema field ${field}.`);
  }

  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  const collectionNames = new Set(collections.map((collection) => collection.name));
  for (const name of ["users", "account", "session", "verification"]) {
    assert.ok(collectionNames.has(name), `Expected Better Auth collection ${name}.`);
  }

  const uniqueLegacyRefIndex = (await db.collection("users").indexes()).find(
    (index) => index.key.legacyRefId === 1,
  );
  assert.equal(uniqueLegacyRefIndex?.unique, true);

});

test("client cannot set server-controlled role or status", async () => {
  const response = await postJson("/api/auth/better/sign-up/email", {
    name: "Unprivileged Spike",
    email: "unprivileged@example.test",
    password: userPassword,
    image: "https://i.ibb.co/test/avatar.png",
    bloodGroup: "A+",
    district: "Dhaka",
    upazila: "Savar",
    role: "admin",
    status: "blocked",
  });
  assert.equal(
    response.response.status,
    200,
    JSON.stringify({ code: response.data.code, message: response.data.message }),
  );

  const user = await db.collection("users").findOne({
    email: "unprivileged@example.test",
  });
  assert.ok(user);
  assert.equal(user.role, "donor");
  assert.equal(user.status, "active");
});

test("registration requires an ImageBB avatar and valid Bangladesh location", async () => {
  const withoutAvatar = await postJson("/api/auth/better/sign-up/email", {
    name: "No Avatar",
    email: "no-avatar@example.test",
    password: userPassword,
    bloodGroup: "A+",
    district: "Dhaka",
    upazila: "Savar",
  });
  assert.equal(withoutAvatar.response.status, 400);
  assert.match(String(withoutAvatar.data.message), /avatar/i);

  const arbitraryUrl = await postJson("/api/auth/better/sign-up/email", {
    name: "Arbitrary Avatar",
    email: "arbitrary-avatar@example.test",
    password: userPassword,
    image: "https://example.com/avatar.png",
    bloodGroup: "A+",
    district: "Dhaka",
    upazila: "Savar",
  });
  assert.equal(arbitraryUrl.response.status, 400);
  assert.match(String(arbitraryUrl.data.message), /ImageBB/i);

  const invalidLocation = await postJson("/api/auth/better/sign-up/email", {
    name: "Wrong Location",
    email: "wrong-location@example.test",
    password: userPassword,
    image: "https://i.ibb.co/test/avatar.png",
    bloodGroup: "A+",
    district: "Dhaka",
    upazila: "NotAnUpazila",
  });
  assert.equal(invalidLocation.response.status, 400);
  assert.equal(
    await db.collection("users").findOne({ email: "wrong-location@example.test" }),
    null,
  );
});

test("blocked accounts cannot sign in or create a new session", async () => {
  const email = "blocked-user@example.test";
  const signUp = await postJson("/api/auth/better/sign-up/email", {
    name: "Blocked User",
    email,
    password: userPassword,
    image: "https://i.ibb.co/test/avatar.png",
    bloodGroup: "B+",
    district: "Dhaka",
    upazila: "Dhamrai",
  });
  assert.equal(signUp.response.status, 200);

  await db.collection("users").updateOne({ email }, { $set: { status: "blocked" } });
  const signIn = await postJson("/api/auth/better/sign-in/email", {
    email,
    password: userPassword,
  });
  assert.equal(signIn.response.status, 403);
  assert.match(String(signIn.data.message), /blocked/i);
  assert.equal(signIn.response.headers.get("set-cookie"), null);
});

test("a user with an existing-format scrypt credential can sign in without a reset", async () => {
  const email = "legacy-password@example.test";
  const legacyHash = await hashPassword(userPassword);
  const signUp = await postJson("/api/auth/better/sign-up/email", {
    name: "Legacy Format Spike",
    email,
    password: userPassword,
    image: "https://i.ibb.co/test/avatar.png",
    bloodGroup: "B+",
    district: "Chattogram",
    upazila: "Hathazari",
  });
  assert.equal(
    signUp.response.status,
    200,
    JSON.stringify({ code: signUp.data.code, message: signUp.data.message }),
  );

  const user = await db.collection("users").findOne({ email });
  assert.ok(user);
  const userId = user._id.toHexString();
  const update = await db.collection("account").updateOne(
    { accountId: userId, providerId: "credential" },
    { $set: { password: legacyHash } },
  );
  assert.equal(update.matchedCount, 1);

  const signIn = await postJson("/api/auth/better/sign-in/email", {
    email,
    password: userPassword,
  });
  assert.equal(signIn.response.status, 200);
  assert.equal((signIn.data.user as Record<string, unknown>).email, email);
});

test("JWT claims are verified through JWKS with issuer, audience, and expiry enforced", async () => {
  const signUp = await postJson("/api/auth/better/sign-up/email", {
    name: "JWT Spike",
    email: "jwt-spike@example.test",
    password: userPassword,
    image: "https://i.ibb.co/test/avatar.png",
    bloodGroup: "AB-",
    district: "Dhaka",
    upazila: "Dohar",
  });
  assert.equal(
    signUp.response.status,
    200,
    JSON.stringify({ code: signUp.data.code, message: signUp.data.message }),
  );

  const cookie = responseCookie(signUp.response);
  const tokenResult = await fetch(`${baseURL}/api/auth/better/token`, {
    headers: { cookie },
  });
  assert.equal(tokenResult.status, 200);
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  assert.ok(collections.some((collection) => collection.name === "jwks"));
  const jwkRecord = await db.collection("jwks").findOne({});
  assert.ok(jwkRecord);
  assert.equal(typeof jwkRecord.publicKey, "string");
  assert.equal(typeof jwkRecord.privateKey, "string");
  assert.ok(jwkRecord.createdAt instanceof Date);
  const { token } = (await tokenResult.json()) as { token: string };
  const verified = await jwtVerify(token, jwks, {
    issuer: baseURL,
    audience: baseURL,
  });
  assert.equal(typeof verified.payload.sub, "string");
  assert.equal(verified.payload.iss, baseURL);
  assert.equal(verified.payload.aud, baseURL);
  assert.ok(typeof verified.payload.exp === "number");
  assert.equal(verified.payload.role, "donor");
  assert.equal(verified.payload.status, "active");

  await assert.rejects(
    jwtVerify(token, jwks, { issuer: "https://wrong-issuer.example" }),
  );
  await assert.rejects(
    jwtVerify(token, jwks, {
      issuer: baseURL,
      audience: "https://wrong-audience.example",
    }),
  );

  await new Promise((resolve) => setTimeout(resolve, 5200));
  await assert.rejects(jwtVerify(token, jwks, { issuer: baseURL, audience: baseURL }));
});

test("JWT key rotation publishes a new key and preserves the prior key during grace", async () => {
  const signUp = await postJson("/api/auth/better/sign-up/email", {
    name: "Rotation Spike",
    email: "rotation-spike@example.test",
    password: userPassword,
    image: "https://i.ibb.co/test/avatar.png",
    bloodGroup: "O-",
    district: "Sylhet",
    upazila: "Beanibazar",
  });
  assert.equal(
    signUp.response.status,
    200,
    JSON.stringify({ code: signUp.data.code, message: signUp.data.message }),
  );
  const cookie = responseCookie(signUp.response);

  const firstTokenResponse = await fetch(`${baseURL}/api/auth/better/token`, {
    headers: { cookie },
  });
  assert.equal(firstTokenResponse.status, 200);
  const firstToken = (await firstTokenResponse.json()) as { token: string };
  const firstHeader = JSON.parse(
    Buffer.from(firstToken.token.split(".")[0]!, "base64url").toString("utf8"),
  ) as { kid: string };
  const firstVerified = await jwtVerify(firstToken.token, jwks, {
    issuer: baseURL,
    audience: baseURL,
  });

  await waitForNextRotation();
  const nextTokenResponse = await fetch(`${baseURL}/api/auth/better/token`, {
    headers: { cookie },
  });
  assert.equal(nextTokenResponse.status, 200);
  const nextToken = (await nextTokenResponse.json()) as { token: string };
  const nextHeader = JSON.parse(
    Buffer.from(nextToken.token.split(".")[0]!, "base64url").toString("utf8"),
  ) as { kid: string };
  const nextVerified = await jwtVerify(nextToken.token, jwks, {
    issuer: baseURL,
    audience: baseURL,
  });

  assert.notEqual(nextHeader.kid, firstHeader.kid);
  assert.equal(typeof firstVerified.payload.sub, "string");
  assert.equal(typeof nextVerified.payload.sub, "string");
  await jwtVerify(firstToken.token, jwks, {
    issuer: baseURL,
    audience: baseURL,
  });

  const currentJwksResponse = await fetch(`${baseURL}/api/auth/better/jwks`);
  assert.equal(currentJwksResponse.status, 200);
  const currentJwks = (await currentJwksResponse.json()) as {
    keys: Array<{ kid: string }>;
  };
  assert.ok(currentJwks.keys.some((key) => key.kid === firstHeader.kid));
  assert.ok(currentJwks.keys.some((key) => key.kid === nextHeader.kid));
});

test("Next.js Better Auth client exposes JWT plugin actions", async () => {
  assert.equal(typeof authClient.token, "function");
  assert.equal(typeof authClient.jwks, "function");
  const result = await authClient.jwks();
  assert.equal(result.error, null);
  assert.ok(result.data.keys.length > 0);
});
