import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";
import mongoose from "mongoose";
import { MongoClient } from "mongodb";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { app, initializeBetterAuth } from "../src/app";
import { closeBetterAuthMongoClient } from "../src/auth/better-auth";
import { connectDatabase } from "../src/config/database";
import { env } from "../src/config/env";
import { ContactMessageModel } from "../src/models/contact-message.model";
import { DonationRequestModel } from "../src/models/donation-request.model";
import { FundingModel } from "../src/models/funding.model";
import { UserModel } from "../src/models/user.model";

// This suite exercises the real Better Auth + MongoDB adapter + Express API
// against an isolated in-memory replica set and local mock provider servers.
// No real credentials, network calls, or shared databases are used.

const password = "test-password-123";
const tinyPng =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

let memoryServer: MongoMemoryReplSet;
let mongoClient: MongoClient;
let httpServer: Server;
let providerServer: Server;
let baseUrl = "";
let providerBase = "";
let databaseName = "";

let validationResponse: Record<string, unknown> = {};
let lastAiRequest: Record<string, unknown> | null = null;
let imgbbUploads = 0;

let adminToken = "";
let adminId = "";
let donorAToken = "";
let donorAId = "";
let donorBToken = "";
let donorBId = "";

function responseCookie(response: Response): string {
  const cookies = response.headers.getSetCookie();
  assert.ok(cookies.length > 0, "Expected Better Auth to set a session cookie.");
  // Behave like a browser cookie jar: a later Set-Cookie with the same name
  // replaces an earlier one instead of sending both to the server.
  const jar = new Map<string, string>();
  for (const raw of cookies) {
    const pair = raw.split(";")[0]!;
    const separator = pair.indexOf("=");
    if (separator > 0) jar.set(pair.slice(0, separator), pair.slice(separator + 1));
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function signUp(
  name: string,
  email: string,
  overrides: Record<string, unknown> = {},
): Promise<{ token: string; cookie: string; id: string; email: string; name: string }> {
  const response = await fetch(`${baseUrl}/api/auth/better/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseUrl },
    body: JSON.stringify({
      name,
      email,
      password,
      image: "https://i.ibb.co/test/avatar.png",
      bloodGroup: "O+",
      district: "Dhaka",
      upazila: "Savar",
      ...overrides,
    }),
  });
  const data = (await response.json()) as Record<string, unknown>;
  assert.equal(response.status, 200, JSON.stringify(data));
  const cookie = responseCookie(response);
  const tokenResponse = await fetch(`${baseUrl}/api/auth/better/token`, {
    headers: { cookie },
  });
  assert.equal(tokenResponse.status, 200, await tokenResponse.clone().text());
  const { token } = (await tokenResponse.json()) as { token: string };
  const user = await UserModel.findOne({ email }).lean();
  assert.ok(user, `Expected a user row for ${email}.`);
  return { token, cookie, id: user._id.toString(), email, name };
}

interface ApiOptions {
  method?: string;
  token?: string;
  body?: unknown;
  form?: Record<string, string>;
}

async function api(
  path: string,
  options: ApiOptions = {},
): Promise<{ status: number; body: any; headers: Headers }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  let body: string | undefined;
  if (options.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(options.form).toString();
  } else if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body,
    redirect: "manual",
  });
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = text.length > 0 ? JSON.parse(text) : null;
  } catch {
    // Non-JSON (for example a redirect body) is returned as text.
  }
  return { status: response.status, body: parsed, headers: response.headers };
}

function requestPayload(overrides: Record<string, unknown> = {}) {
  return {
    recipientName: "Rahim Uddin",
    recipientDistrict: "Dhaka",
    recipientUpazila: "Savar",
    hospitalName: "Savar Upazila Health Complex",
    address: "Savar, Dhaka",
    bloodGroup: "O+",
    donationDate: "2026-12-30",
    donationTime: "10:00 AM",
    message: "Need O+ blood for a scheduled surgery.",
    ...overrides,
  };
}

async function startListening(server: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Test server did not expose a TCP port.");
  }
  return `http://127.0.0.1:${address.port}`;
}

function closeServer(server: Server | undefined): Promise<void> {
  if (!server?.listening) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

before(async () => {
  databaseName = `crimsoncare_integration_${process.pid}_${Date.now()}`;
  memoryServer = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    instance: { dbName: databaseName },
  });
  mongoClient = new MongoClient(memoryServer.getUri());
  await mongoClient.connect();

  providerServer = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
    });
    request.on("end", () => {
      const origin = `http://${request.headers.host}`;
      const url = new URL(request.url ?? "/", origin);
      const json = (status: number, payload: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(payload));
      };

      if (url.pathname === "/imgbb") {
        imgbbUploads += 1;
        assert.equal(url.searchParams.get("key"), "test-imgbb-key");
        assert.match(raw, /name="image"/);
        json(200, {
          success: true,
          data: { url: "https://i.ibb.co/test/uploaded-avatar.png" },
        });
        return;
      }

      if (url.pathname === "/ssl/gw") {
        const params = new URLSearchParams(raw);
        assert.equal(params.get("store_id"), "test-store");
        json(200, {
          status: "SUCCESS",
          GatewayPageURL: `${origin}/mock-gateway`,
          sessionkey: "test-session-key",
        });
        return;
      }

      if (url.pathname === "/ssl/validate") {
        json(200, validationResponse);
        return;
      }

      if (url.pathname === "/ai/chat") {
        lastAiRequest = JSON.parse(raw) as Record<string, unknown>;
        json(200, {
          choices: [
            {
              message: {
                content: "Eat a light meal and drink water before donating.",
              },
            },
          ],
        });
        return;
      }

      json(404, { error: "not found" });
    });
  });
  providerBase = await startListening(providerServer);

  httpServer = createServer(app);
  baseUrl = await startListening(httpServer);

  env.mongoUri = memoryServer.getUri();
  env.mongoDbName = databaseName;
  env.nodeEnv = "test";
  env.clientOrigin = baseUrl;
  env.betterAuthUrl = baseUrl;
  env.betterAuthSecret = "integration-test-secret-not-used-anywhere-else";
  env.betterAuthBasePath = "/api/auth/better";
  env.imgbbApiKey = "";
  env.imgbbApiUrl = `${providerBase}/imgbb`;
  env.aiApiKey = "";
  env.aiApiUrl = `${providerBase}/ai/chat`;
  env.aiModel = "test-model";
  env.sslcommerzStoreId = "";
  env.sslcommerzStorePassword = "";
  env.sslcommerzApiUrl = `${providerBase}/ssl/gw`;
  env.sslcommerzValidatorUrl = `${providerBase}/ssl/validate`;

  await connectDatabase();
  // Build Mongoose collections and indexes up front so Better Auth's sign-up
  // transaction never races with implicit collection/index creation.
  await Promise.all([
    UserModel.init(),
    FundingModel.init(),
    ContactMessageModel.init(),
    DonationRequestModel.init(),
  ]);
  await initializeBetterAuth();

  const admin = await signUp("Admin Account", "integration-admin@example.test");
  adminToken = admin.token;
  adminId = admin.id;
  await UserModel.updateOne({ _id: adminId }, { $set: { role: "admin" } });

  const donorA = await signUp("Donor Alpha", "integration-donor-a@example.test");
  donorAToken = donorA.token;
  donorAId = donorA.id;
  const donorB = await signUp("Donor Beta", "integration-donor-b@example.test");
  donorBToken = donorB.token;
  donorBId = donorB.id;
});

after(async () => {
  await closeBetterAuthMongoClient();
  await mongoose.disconnect();
  await closeServer(httpServer);
  await closeServer(providerServer);
  if (mongoClient) await mongoClient.close();
  if (memoryServer) await memoryServer.stop();
});

test("registration creates a default donor and profile updates keep email immutable", async () => {
  const user = await signUp(
    "Profile Tester",
    "profile-tester@example.test",
    {
      role: "admin",
      status: "blocked",
      district: "dhaka",
      upazila: "savar",
    },
  );
  const stored = await UserModel.findById(user.id).lean();
  assert.ok(stored);
  assert.equal(stored.role, "donor");
  assert.equal(stored.status, "active");
  assert.equal(stored.district, "Dhaka");
  assert.equal(stored.upazila, "Savar");
  assert.equal(stored.image, "https://i.ibb.co/test/avatar.png");
  assert.equal("passwordHash" in stored, false);

  const profile = await api("/api/users/me", { token: user.token });
  assert.equal(profile.status, 200);
  assert.equal(profile.body.data.email, user.email);
  assert.equal(profile.body.data.role, "donor");
  assert.equal(profile.body.data.avatarUrl, "https://i.ibb.co/test/avatar.png");

  const emailEdit = await api("/api/users/me", {
    method: "PATCH",
    token: user.token,
    body: { email: "changed@example.test" },
  });
  assert.equal(emailEdit.status, 400);

  const invalidLocation = await api("/api/users/me", {
    method: "PATCH",
    token: user.token,
    body: { district: "Dhaka", upazila: "NotAnUpazila" },
  });
  assert.equal(invalidLocation.status, 400);

  const update = await api("/api/users/me", {
    method: "PATCH",
    token: user.token,
    body: {
      name: "Profile Tester Updated",
      bloodGroup: "AB+",
      district: "Chattogram",
      upazila: "Hathazari",
      avatarUrl: "https://i.ibb.co/test/updated-avatar.png",
    },
  });
  assert.equal(update.status, 200);
  assert.equal(update.body.data.name, "Profile Tester Updated");
  assert.equal(update.body.data.bloodGroup, "AB+");
  assert.equal(update.body.data.district, "Chattogram");
  assert.equal(update.body.data.upazila, "Hathazari");
  assert.equal(update.body.data.avatarUrl, "https://i.ibb.co/test/updated-avatar.png");
  assert.equal(update.body.data.email, user.email);

  const thirdPartyAvatar = await api("/api/users/me", {
    method: "PATCH",
    token: user.token,
    body: { avatarUrl: "https://example.com/not-imagebb.png" },
  });
  assert.equal(thirdPartyAvatar.status, 400);
});

test("registration rejects missing or non-ImageBB avatars and invalid locations", async () => {
  const signUpRaw = (payload: Record<string, unknown>) =>
    fetch(`${baseUrl}/api/auth/better/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseUrl },
      body: JSON.stringify(payload),
    });

  const missingAvatar = await signUpRaw({
    name: "No Avatar",
    email: "integration-no-avatar@example.test",
    password,
    bloodGroup: "A+",
    district: "Dhaka",
    upazila: "Savar",
  });
  assert.equal(missingAvatar.status, 400);

  const externalAvatar = await signUpRaw({
    name: "External Avatar",
    email: "integration-external-avatar@example.test",
    password,
    image: "https://example.com/avatar.png",
    bloodGroup: "A+",
    district: "Dhaka",
    upazila: "Savar",
  });
  assert.equal(externalAvatar.status, 400);

  const invalidUpazila = await signUpRaw({
    name: "Wrong Upazila",
    email: "integration-wrong-upazila@example.test",
    password,
    image: "https://i.ibb.co/test/avatar.png",
    bloodGroup: "A+",
    district: "Dhaka",
    upazila: "Hathazari",
  });
  assert.equal(invalidUpazila.status, 400);
  assert.equal(
    await UserModel.findOne({ email: "integration-wrong-upazila@example.test" }).lean(),
    null,
  );
});

test("blocked accounts cannot sign in, use existing tokens, or create requests", async () => {
  const user = await signUp("Blocked Donor", "blocked-donor@example.test");

  const block = await api(`/api/users/${user.id}/status`, {
    method: "PATCH",
    token: adminToken,
    body: { status: "blocked" },
  });
  assert.equal(block.status, 200);
  assert.equal(block.body.data.status, "blocked");

  const blockedToken = await api("/api/users/me", { token: user.token });
  assert.equal(blockedToken.status, 403);
  assert.match(String(blockedToken.body.message), /blocked/i);

  const blockedCreate = await api("/api/donation-requests", {
    method: "POST",
    token: user.token,
    body: requestPayload(),
  });
  assert.equal(blockedCreate.status, 403);

  const signIn = await fetch(`${baseUrl}/api/auth/better/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseUrl },
    body: JSON.stringify({ email: user.email, password }),
  });
  assert.equal(signIn.status, 403);
  assert.equal(signIn.headers.get("set-cookie"), null);

  const unblock = await api(`/api/users/${user.id}/status`, {
    method: "PATCH",
    token: adminToken,
    body: { status: "active" },
  });
  assert.equal(unblock.status, 200);
  assert.equal((await api("/api/users/me", { token: user.token })).status, 200);
});

test("role permissions and donation request lifecycle are enforced on the server", async () => {
  const volunteer = await signUp("Volunteer Account", "integration-volunteer@example.test");
  const promote = await api(`/api/users/${volunteer.id}/role`, {
    method: "PATCH",
    token: adminToken,
    body: { role: "volunteer" },
  });
  assert.equal(promote.status, 200);
  assert.equal(promote.body.data.role, "volunteer");

  // Donor creates a request; validation canonicalises location and defaults status.
  const created = await api("/api/donation-requests", {
    method: "POST",
    token: donorAToken,
    body: requestPayload({ recipientDistrict: "dhaka", recipientUpazila: "savar" }),
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.status, "pending");
  assert.equal(created.body.data.recipientDistrict, "Dhaka");
  assert.equal(created.body.data.donorId, null);
  const requestId = created.body.data._id as string;

  const invalidLocation = await api("/api/donation-requests", {
    method: "POST",
    token: donorAToken,
    body: requestPayload({ recipientDistrict: "Dhaka", recipientUpazila: "Hathazari" }),
  });
  assert.equal(invalidLocation.status, 400);

  // Public board shows pending requests without private details.
  const publicList = await api("/api/donation-requests/public?limit=100");
  assert.equal(publicList.status, 200);
  const publicRow = (publicList.body.data as Array<Record<string, unknown>>).find(
    (row) => row._id === requestId,
  );
  assert.ok(publicRow);
  assert.equal("requesterEmail" in publicRow, false);
  assert.equal("message" in publicRow, false);
  assert.equal("hospitalName" in publicRow, false);
  assert.equal((await api(`/api/donation-requests/public/${requestId}`)).status, 404);

  // Donors cannot list every request, but can read and edit their own pending one.
  assert.equal((await api("/api/donation-requests", { token: donorAToken })).status, 403);
  assert.equal(
    (
      await api(`/api/donation-requests/${requestId}`, {
        method: "PATCH",
        token: donorBToken,
        body: { recipientName: "Hijacked" },
      })
    ).status,
    403,
  );
  assert.equal(
    (await api(`/api/donation-requests/${requestId}`, { method: "DELETE", token: donorBToken }))
      .status,
    403,
  );
  const editOwn = await api(`/api/donation-requests/${requestId}`, {
    method: "PATCH",
    token: donorAToken,
    body: { recipientName: "Rahim Uddin Updated" },
  });
  assert.equal(editOwn.status, 200);
  assert.equal(editOwn.body.data.recipientName, "Rahim Uddin Updated");
  const editInvalid = await api(`/api/donation-requests/${requestId}`, {
    method: "PATCH",
    token: donorAToken,
    body: { recipientUpazila: "NotAnUpazila" },
  });
  assert.equal(editInvalid.status, 400);
  const earlyStatus = await api(`/api/donation-requests/${requestId}/status`, {
    method: "PATCH",
    token: donorAToken,
    body: { status: "done" },
  });
  assert.equal(earlyStatus.status, 409);

  // A volunteer cannot claim a request, only donors can respond.
  const volunteerClaim = await api(`/api/donation-requests/${requestId}/confirm-donation`, {
    method: "POST",
    token: volunteer.token,
  });
  assert.equal(volunteerClaim.status, 403);

  // Donor B claims the pending request.
  const claimed = await api(`/api/donation-requests/${requestId}/confirm-donation`, {
    method: "POST",
    token: donorBToken,
  });
  assert.equal(claimed.status, 200);
  assert.equal(claimed.body.data.status, "inprogress");
  assert.equal(claimed.body.data.donorId, donorBId);
  assert.equal(claimed.body.data.donorEmail, "integration-donor-b@example.test");

  const secondClaim = await api(`/api/donation-requests/${requestId}/confirm-donation`, {
    method: "POST",
    token: donorAToken,
  });
  assert.equal(secondClaim.status, 409);

  // Coordination contacts are only visible to the requester, assigned donor, and admins.
  const ownerView = await api(`/api/donation-requests/${requestId}`, { token: donorAToken });
  assert.equal(ownerView.status, 200);
  assert.equal(ownerView.body.data.donorEmail, "integration-donor-b@example.test");
  const donorView = await api(`/api/donation-requests/${requestId}`, { token: donorBToken });
  assert.equal(donorView.body.data.requesterEmail, "integration-donor-a@example.test");
  const volunteerView = await api(`/api/donation-requests/${requestId}`, {
    token: volunteer.token,
  });
  assert.equal(volunteerView.status, 200);
  assert.equal(volunteerView.body.data.requesterEmail, null);
  assert.equal(volunteerView.body.data.donorEmail, null);
  const adminView = await api(`/api/donation-requests/${requestId}`, { token: adminToken });
  assert.equal(adminView.body.data.requesterEmail, "integration-donor-a@example.test");

  // In-progress requests cannot be edited or deleted.
  const editInProgress = await api(`/api/donation-requests/${requestId}`, {
    method: "PATCH",
    token: donorAToken,
    body: { recipientName: "Too Late" },
  });
  assert.equal(editInProgress.status, 409);
  assert.equal(
    (await api(`/api/donation-requests/${requestId}`, { method: "DELETE", token: donorAToken }))
      .status,
    409,
  );

  // Owner completes the lifecycle; no further transitions are accepted.
  const done = await api(`/api/donation-requests/${requestId}/status`, {
    method: "PATCH",
    token: donorAToken,
    body: { status: "done" },
  });
  assert.equal(done.status, 200);
  assert.equal(done.body.data.status, "done");
  const afterDone = await api(`/api/donation-requests/${requestId}/status`, {
    method: "PATCH",
    token: adminToken,
    body: { status: "canceled" },
  });
  assert.equal(afterDone.status, 409);

  // Volunteer permissions: list/filter all requests, update status only, and create.
  const second = await api("/api/donation-requests", {
    method: "POST",
    token: donorAToken,
    body: requestPayload({ recipientName: "Second Recipient" }),
  });
  assert.equal(second.status, 201);
  const secondId = second.body.data._id as string;
  assert.equal(
    (
      await api(`/api/donation-requests/${secondId}/confirm-donation`, {
        method: "POST",
        token: donorBToken,
      })
    ).status,
    200,
  );

  const filtered = await api("/api/donation-requests?status=inprogress&limit=100", {
    token: volunteer.token,
  });
  assert.equal(filtered.status, 200);
  assert.ok(
    (filtered.body.data as Array<{ _id: string }>).some((row) => row._id === secondId),
  );

  const volunteerEdit = await api(`/api/donation-requests/${secondId}`, {
    method: "PATCH",
    token: volunteer.token,
    body: { recipientName: "Volunteer Edit" },
  });
  assert.equal(volunteerEdit.status, 403);
  const volunteerDelete = await api(`/api/donation-requests/${secondId}`, {
    method: "DELETE",
    token: volunteer.token,
  });
  assert.equal(volunteerDelete.status, 403);
  const volunteerStatus = await api(`/api/donation-requests/${secondId}/status`, {
    method: "PATCH",
    token: volunteer.token,
    body: { status: "canceled" },
  });
  assert.equal(volunteerStatus.status, 200);
  assert.equal(volunteerStatus.body.data.status, "canceled");

  const volunteerCreate = await api("/api/donation-requests", {
    method: "POST",
    token: volunteer.token,
    body: requestPayload({ recipientName: "Volunteer Created" }),
  });
  assert.equal(volunteerCreate.status, 201);
  assert.equal(volunteerCreate.body.data.requesterEmail, volunteer.email);
  // Volunteers can manage the requests they created themselves while pending,
  // but never requests created by other people (checked above).
  const ownVolunteerRequestId = volunteerCreate.body.data._id as string;
  const volunteerEditOwn = await api(`/api/donation-requests/${ownVolunteerRequestId}`, {
    method: "PATCH",
    token: volunteer.token,
    body: { recipientName: "Volunteer Edited Own" },
  });
  assert.equal(volunteerEditOwn.status, 200);
  assert.equal(volunteerEditOwn.body.data.recipientName, "Volunteer Edited Own");
  const volunteerDeleteOwn = await api(`/api/donation-requests/${ownVolunteerRequestId}`, {
    method: "DELETE",
    token: volunteer.token,
  });
  assert.equal(volunteerDeleteOwn.status, 200);

  // Admin privileges: edit/delete any request, but still cannot claim as a donor.
  const third = await api("/api/donation-requests", {
    method: "POST",
    token: donorAToken,
    body: requestPayload({ recipientName: "Admin Managed" }),
  });
  assert.equal(third.status, 201);
  const thirdId = third.body.data._id as string;
  assert.equal(
    (
      await api(`/api/donation-requests/${thirdId}/confirm-donation`, {
        method: "POST",
        token: adminToken,
      })
    ).status,
    403,
  );
  const adminEdit = await api(`/api/donation-requests/${thirdId}`, {
    method: "PATCH",
    token: adminToken,
    body: { hospitalName: "Dhaka Medical College Hospital" },
  });
  assert.equal(adminEdit.status, 200);
  assert.equal(adminEdit.body.data.hospitalName, "Dhaka Medical College Hospital");
  const adminDelete = await api(`/api/donation-requests/${thirdId}`, {
    method: "DELETE",
    token: adminToken,
  });
  assert.equal(adminDelete.status, 200);

  const fourth = await api("/api/donation-requests", {
    method: "POST",
    token: donorAToken,
    body: requestPayload({ recipientName: "Admin Finishes" }),
  });
  const fourthId = fourth.body.data._id as string;
  assert.equal(
    (
      await api(`/api/donation-requests/${fourthId}/confirm-donation`, {
        method: "POST",
        token: donorBToken,
      })
    ).status,
    200,
  );
  const adminDone = await api(`/api/donation-requests/${fourthId}/status`, {
    method: "PATCH",
    token: adminToken,
    body: { status: "done" },
  });
  assert.equal(adminDone.status, 200);

  // Concurrent claims on an admin-created request: exactly one donor wins.
  const race = await api("/api/donation-requests", {
    method: "POST",
    token: adminToken,
    body: requestPayload({ recipientName: "Concurrent Claim" }),
  });
  assert.equal(race.status, 201);
  const raceId = race.body.data._id as string;
  const claims = await Promise.all([
    api(`/api/donation-requests/${raceId}/confirm-donation`, {
      method: "POST",
      token: donorAToken,
    }),
    api(`/api/donation-requests/${raceId}/confirm-donation`, {
      method: "POST",
      token: donorBToken,
    }),
  ]);
  assert.deepEqual(claims.map((result) => result.status).sort(), [200, 409]);
  const raceAfter = await api(`/api/donation-requests/${raceId}`, { token: adminToken });
  assert.equal(raceAfter.body.data.status, "inprogress");
  assert.ok(["Donor Alpha", "Donor Beta"].includes(raceAfter.body.data.donorName));
});

test("donor search accepts only valid location pairs and returns active donors only", async () => {
  const active = await signUp("Search Active Donor", "search-active@example.test", {
    bloodGroup: "A+",
    district: "Dhaka",
    upazila: "Savar",
  });
  const blocked = await signUp("Search Blocked Donor", "search-blocked@example.test", {
    bloodGroup: "A+",
    district: "Dhaka",
    upazila: "Savar",
  });
  const volunteer = await signUp("Search Volunteer", "search-volunteer@example.test", {
    bloodGroup: "A+",
    district: "Dhaka",
    upazila: "Savar",
  });
  await signUp("Search Other Donor", "search-other@example.test", {
    bloodGroup: "A+",
    district: "Dhaka",
    upazila: "Dhamrai",
  });

  assert.equal(
    (
      await api(`/api/users/${blocked.id}/status`, {
        method: "PATCH",
        token: adminToken,
        body: { status: "blocked" },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await api(`/api/users/${volunteer.id}/role`, {
        method: "PATCH",
        token: adminToken,
        body: { role: "volunteer" },
      })
    ).status,
    200,
  );

  const search = await api(
    "/api/donors/search?bloodGroup=A%2B&district=Dhaka&upazila=Savar&limit=100",
  );
  assert.equal(search.status, 200);
  const names = (search.body.data as Array<Record<string, unknown>>).map((donor) => donor.name);
  assert.ok(names.includes("Search Active Donor"));
  assert.equal(names.includes("Search Blocked Donor"), false);
  assert.equal(names.includes("Search Volunteer"), false);
  assert.equal(names.includes("Search Other Donor"), false);
  for (const donor of search.body.data as Array<Record<string, unknown>>) {
    assert.equal("email" in donor, false);
    assert.equal(donor.district, "Dhaka");
    assert.equal(donor.upazila, "Savar");
    assert.equal(donor.bloodGroup, "A+");
  }
  // Sanity check that the active donor is really in the database.
  assert.ok(active.id);

  assert.equal(
    (
      await api("/api/donors/search?bloodGroup=A%2B&district=Dhaka&upazila=Hathazari")
    ).status,
    400,
  );
  assert.equal((await api("/api/donors/search?district=Dhaka&upazila=Savar")).status, 400);
});

test("contact messages are validated, stored, and listed for admins only", async () => {
  const invalid = await api("/api/contact", {
    method: "POST",
    body: { name: "A", email: "bad", subject: "Hi", message: "short" },
  });
  assert.equal(invalid.status, 400);

  const submitted = await api("/api/contact", {
    method: "POST",
    body: {
      name: "Community Member",
      email: "member@example.test",
      subject: "Question about requests",
      message: "How do I create a donation request for a relative?",
    },
  });
  assert.equal(submitted.status, 201);
  assert.match(String(submitted.body.message), /received/i);

  const stored = await ContactMessageModel.findOne({ email: "member@example.test" }).lean();
  assert.ok(stored);
  assert.equal(stored.subject, "Question about requests");

  assert.equal((await api("/api/contact")).status, 401);
  assert.equal((await api("/api/contact", { token: donorAToken })).status, 403);
  const listed = await api("/api/contact?limit=10", { token: adminToken });
  assert.equal(listed.status, 200);
  assert.ok(
    (listed.body.data as Array<{ email: string }>).some(
      (item) => item.email === "member@example.test",
    ),
  );
});

test("ImageBB uploads and the AI assistant use configured providers", async () => {
  env.imgbbApiKey = "test-imgbb-key";
  env.aiApiKey = "test-ai-key";

  const uploaded = await api("/api/uploads/avatar", {
    method: "POST",
    body: { image: tinyPng },
  });
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
  assert.equal(uploaded.body.data.url, "https://i.ibb.co/test/uploaded-avatar.png");
  assert.equal(imgbbUploads, 1);

  const rejected = await api("/api/uploads/avatar", {
    method: "POST",
    body: { image: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" },
  });
  assert.equal(rejected.status, 400);

  const answer = await api("/api/chatbot", {
    method: "POST",
    body: { question: "How should I prepare before donating blood?" },
  });
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  assert.match(String(answer.body.data.answer), /light meal/i);
  assert.match(String(answer.body.data.answer), /not personalized medical advice/i);
  assert.ok(lastAiRequest);
  const messages = lastAiRequest.messages as Array<{ role: string; content: string }>;
  assert.equal(messages[0]?.role, "system");
  assert.match(messages[0]?.content ?? "", /Do not diagnose/i);
  assert.equal(messages[1]?.content, "How should I prepare before donating blood?");
});

test("verified funding flow is authenticated, server-verified, and idempotent", async () => {
  assert.equal((await api("/api/fundings")).status, 401);

  // Provider configuration is absent at first and fails safely.
  const unconfigured = await api("/api/fundings", {
    method: "POST",
    token: donorAToken,
    body: { amountMinor: 10000 },
  });
  assert.equal(unconfigured.status, 503);

  env.sslcommerzStoreId = "test-store";
  env.sslcommerzStorePassword = "test-password";

  for (const amountMinor of [50, 100.5, "100", -1000]) {
    const invalid = await api("/api/fundings", {
      method: "POST",
      token: donorAToken,
      body: { amountMinor },
    });
    assert.equal(invalid.status, 400, `amountMinor=${String(amountMinor)}`);
  }

  const checkout = await api("/api/fundings", {
    method: "POST",
    token: donorAToken,
    body: { amountMinor: 12550 },
  });
  assert.equal(checkout.status, 201, JSON.stringify(checkout.body));
  assert.equal(checkout.body.data.gatewayUrl, `${providerBase}/mock-gateway`);
  assert.equal(checkout.body.data.amountMinor, 12550);
  assert.equal(checkout.body.data.currency, "BDT");
  const transactionId = checkout.body.data.transactionId as string;

  const pending = await FundingModel.findOne({ transactionId }).lean();
  assert.ok(pending);
  assert.equal(pending.paymentStatus, "pending");
  assert.equal(pending.amountMinor, 12550);
  assert.equal(pending.fundingDate, null);
  assert.equal(pending.providerSessionId, "test-session-key");
  assert.equal(pending.userId.toString(), donorAId);

  // A pending checkout is never shown as funding.
  const before = await api("/api/fundings", { token: adminToken });
  assert.equal(before.status, 200);
  assert.equal(before.body.summary.totalMinor, 0);
  assert.equal(before.body.summary.count, 0);
  assert.equal(before.body.data.length, 0);

  validationResponse = {
    status: "VALID",
    tran_id: transactionId,
    amount: "125.50",
    currency: "BDT",
    bank_tran_id: "BANK-REF-1",
    store_id: "test-store",
  };

  const ipn = await api("/api/fundings/ipn", {
    method: "POST",
    form: { val_id: "val-1", tran_id: transactionId },
  });
  assert.equal(ipn.status, 200, JSON.stringify(ipn.body));

  const succeeded = await FundingModel.findOne({ transactionId }).lean();
  assert.ok(succeeded);
  assert.equal(succeeded.paymentStatus, "succeeded");
  assert.equal(succeeded.providerPaymentId, "val-1");
  assert.ok(succeeded.fundingDate instanceof Date);
  const firstFundingDate = succeeded.fundingDate.getTime();

  // Replaying the same notification must not create or change paid totals.
  const replay = await api("/api/fundings/ipn", {
    method: "POST",
    form: { val_id: "val-1", tran_id: transactionId },
  });
  assert.equal(replay.status, 200);
  assert.equal(await FundingModel.countDocuments({ transactionId }), 1);
  const afterReplay = await FundingModel.findOne({ transactionId }).lean();
  assert.equal(afterReplay?.fundingDate?.getTime(), firstFundingDate);

  const listed = await api("/api/fundings", { token: donorAToken });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.summary.totalMinor, 12550);
  assert.equal(listed.body.summary.count, 1);
  assert.equal(listed.body.data.length, 1);
  assert.equal(listed.body.data[0].userName, "Donor Alpha");
  assert.equal(listed.body.data[0].amountMinor, 12550);
  assert.ok(listed.body.data[0].fundingDate);

  // An amount mismatch reported by the validator is rejected and never marked paid.
  const tamperedCheckout = await api("/api/fundings", {
    method: "POST",
    token: donorAToken,
    body: { amountMinor: 5000 },
  });
  assert.equal(tamperedCheckout.status, 201);
  const tamperedTran = tamperedCheckout.body.data.transactionId as string;
  validationResponse = {
    status: "VALID",
    tran_id: tamperedTran,
    amount: "1.00",
    currency: "BDT",
    store_id: "test-store",
  };
  const tampered = await api("/api/fundings/ipn", {
    method: "POST",
    form: { val_id: "val-tampered", tran_id: tamperedTran },
  });
  assert.equal(tampered.status, 400);
  const tamperedRecord = await FundingModel.findOne({ transactionId: tamperedTran }).lean();
  assert.notEqual(tamperedRecord?.paymentStatus, "succeeded");
  assert.equal(tamperedRecord?.fundingDate, null);
  // A later authentic verification for the same checkout can still complete it.
  validationResponse = {
    status: "VALID",
    tran_id: tamperedTran,
    amount: "50.00",
    currency: "BDT",
    store_id: "test-store",
  };
  const lateValid = await api("/api/fundings/ipn", {
    method: "POST",
    form: { val_id: "val-tampered-late", tran_id: tamperedTran },
  });
  assert.equal(lateValid.status, 200, JSON.stringify(lateValid.body));

  // Browser success callback verifies server-side then redirects to the client.
  const callbackCheckout = await api("/api/fundings", {
    method: "POST",
    token: donorBToken,
    body: { amountMinor: 3000 },
  });
  assert.equal(callbackCheckout.status, 201);
  const callbackTran = callbackCheckout.body.data.transactionId as string;
  validationResponse = {
    status: "VALIDATED",
    tran_id: callbackTran,
    amount: "30.00",
    currency: "BDT",
    store_id: "test-store",
  };
  const successCallback = await api("/api/fundings/success", {
    method: "POST",
    form: { val_id: "val-2", tran_id: callbackTran },
  });
  assert.equal(successCallback.status, 303);
  assert.equal(successCallback.headers.get("location"), `${baseUrl}/funding?payment=success`);

  // A forged fail callback cannot mark an already verified payment as failed.
  await api("/api/fundings/fail", {
    method: "POST",
    form: { tran_id: callbackTran },
  });
  const stillSucceeded = await FundingModel.findOne({ transactionId: callbackTran }).lean();
  assert.equal(stillSucceeded?.paymentStatus, "succeeded");

  const totals = await api("/api/fundings?limit=10", { token: adminToken });
  assert.equal(totals.body.summary.totalMinor, 20550);
  assert.equal(totals.body.summary.count, 3);

  // Dashboard statistics use verified funding only, and admin/volunteer stats match.
  const volunteer = await signUp("Stats Volunteer", "stats-volunteer@example.test");
  await api(`/api/users/${volunteer.id}/role`, {
    method: "PATCH",
    token: adminToken,
    body: { role: "volunteer" },
  });
  const adminStats = await api("/api/dashboard/stats", { token: adminToken });
  const volunteerStats = await api("/api/dashboard/stats", { token: volunteer.token });
  assert.equal(adminStats.status, 200);
  assert.equal(volunteerStats.status, 200);
  assert.deepEqual(volunteerStats.body.data, adminStats.body.data);
  assert.equal(adminStats.body.data.totalFundingMinor, 20550);
  assert.equal(adminStats.body.data.successfulFundingCount, 3);
  assert.equal(adminStats.body.data.fundingCurrency, "BDT");
  assert.equal("recentRequests" in adminStats.body.data, false);
  assert.equal(adminStats.body.data.monthlyRequests.length, 6);
  assert.ok(adminStats.body.data.requestsByStatus);

  const donorStats = await api("/api/dashboard/stats", { token: donorAToken });
  assert.equal(donorStats.status, 200);
  assert.ok(donorStats.body.data.recentRequests.length <= 3);
  assert.ok(donorStats.body.data.recentRequests.length > 0);
  for (const row of donorStats.body.data.recentRequests as Array<Record<string, unknown>>) {
    assert.equal(row.requesterId, undefined);
    assert.equal(row.requesterEmail, undefined);
  }
});
