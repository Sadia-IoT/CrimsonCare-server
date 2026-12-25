import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Server } from "node:http";
import { env } from "../src/config/env";

env.jwtSecret = "test-only-secret-that-is-at-least-thirty-two-characters";

import { app } from "../src/app";
import { coordinationDetailsForViewer } from "../src/controllers/donation-requests.controller";
import {
  createAccessToken,
  hashPassword,
  verifyAccessToken,
  verifyPassword,
} from "../src/utils/crypto";

let server: Server;
let baseUrl = "";

before(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Could not start the test HTTP server.");
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function request(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

test("health endpoint reports server status", async () => {
  const result = await request("/api/health");
  assert.equal(result.status, 200);
  assert.equal(result.body.status, "ok");
});

test("readiness endpoint rejects requests until MongoDB and Better Auth are ready", async () => {
  const result = await request("/api/health/ready");
  assert.equal(result.status, 503);
  assert.equal(result.body.status, "unavailable");
});

test("request coordination contacts are visible only to participants and admins", () => {
  const details = {
    requesterName: "Request Owner",
    requesterEmail: "owner@example.test",
    donorName: "Assigned Donor",
    donorEmail: "donor@example.test",
  };
  const request = { requesterId: "owner-id", donorId: "donor-id" };
  const hidden = {
    requesterName: null,
    requesterEmail: null,
    donorName: null,
    donorEmail: null,
  };

  assert.deepEqual(
    coordinationDetailsForViewer(details, request, { id: "other-id", role: "donor" }),
    hidden,
  );
  assert.deepEqual(
    coordinationDetailsForViewer(details, request, { id: "owner-id", role: "donor" }),
    details,
  );
  assert.deepEqual(
    coordinationDetailsForViewer(details, request, { id: "donor-id", role: "donor" }),
    details,
  );
  assert.deepEqual(
    coordinationDetailsForViewer(details, request, { id: "admin-id", role: "admin" }),
    details,
  );
});

test("location endpoints serve the assignment dataset and reject unknown districts", async () => {
  const districtResponse = await request("/api/locations/districts");
  assert.equal(districtResponse.status, 200);
  const districts = districtResponse.body.data as Array<{ id: string; name: string }>;
  assert.equal(districts.length, 64);
  const dhaka = districts.find((district) => district.name === "Dhaka");
  assert.ok(dhaka);

  const upazilaResponse = await request(
    `/api/locations/districts/${dhaka.id}/upazilas`,
  );
  assert.equal(upazilaResponse.status, 200);
  assert.ok((upazilaResponse.body.data as string[]).includes("Savar"));

  const unknownDistrict = await request("/api/locations/districts/unknown/upazilas");
  assert.equal(unknownDistrict.status, 400);
});

test("registration and login validate input before database access", async () => {
  const registration = await request("/api/auth/register", "POST", {});
  assert.equal(registration.status, 400);
  assert.equal(registration.body.success, false);

  const login = await request("/api/auth/login", "POST", { email: "invalid" });
  assert.equal(login.status, 400);
  assert.equal(login.body.success, false);
});

test("auth token password hashing and password verification work", async () => {
  const storedPassword = await hashPassword("test-password-123");
  assert.equal(await verifyPassword("test-password-123", storedPassword), true);
  assert.equal(await verifyPassword("wrong-password", storedPassword), false);

  const token = createAccessToken("507f1f77bcf86cd799439011");
  assert.equal(verifyAccessToken(token), "507f1f77bcf86cd799439011");
  assert.throws(() => verifyAccessToken(`${token.slice(0, -1)}x`), { statusCode: 401 });
});

test("private user endpoints reject unauthenticated requests", async () => {
  const cases: Array<[string, string, unknown?]> = [
    ["/api/auth/me", "GET"],
    ["/api/users/me", "GET"],
    ["/api/users/me", "PATCH", { name: "Updated" }],
    ["/api/users", "GET"],
    ["/api/users/507f1f77bcf86cd799439011/status", "PATCH", { status: "blocked" }],
    ["/api/users/507f1f77bcf86cd799439011/role", "PATCH", { role: "admin" }],
  ];

  for (const [path, method, body] of cases) {
    const result = await request(path, method, body);
    assert.equal(result.status, 401, `${method} ${path}`);
  }
});

test("donor search validates query and returns explicit unavailable status without MongoDB", async () => {
  const invalid = await request("/api/donors/search");
  assert.equal(invalid.status, 400);

  const unavailable = await request(
    "/api/donors/search?bloodGroup=O%2B&district=Dhaka&upazila=Savar",
  );
  assert.equal(unavailable.status, 503);
});

test("chatbot validates questions and reports missing provider configuration", async () => {
  env.aiApiKey = "";

  const invalid = await request("/api/chatbot", "POST", { question: " " });
  assert.equal(invalid.status, 400);

  const unexpectedField = await request("/api/chatbot", "POST", {
    question: "How do I prepare?",
    role: "admin",
  });
  assert.equal(unexpectedField.status, 400);

  const unavailable = await request("/api/chatbot", "POST", {
    question: "How can I prepare for a donation?",
  });
  assert.equal(unavailable.status, 503);
  assert.match(String(unavailable.body.message), /not configured/i);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const requestResult = await request("/api/chatbot", "POST", {
      question: "What should I expect?",
    });
    assert.equal(requestResult.status, 503);
  }
  const rateLimited = await request("/api/chatbot", "POST", {
    question: "What should I do after donating?",
  });
  assert.equal(rateLimited.status, 429);
});

test("donation request routes validate public queries and protect private actions", async () => {
  const invalidPublicList = await request("/api/donation-requests/public?page=0");
  assert.equal(invalidPublicList.status, 400);

  const publicList = await request("/api/donation-requests/public");
  assert.equal(publicList.status, 503);

  const invalidPublicDetail = await request("/api/donation-requests/public/not-an-id");
  assert.equal(invalidPublicDetail.status, 400);

  const unavailablePublicDetail = await request(
    "/api/donation-requests/public/507f1f77bcf86cd799439011",
  );
  assert.equal(unavailablePublicDetail.status, 503);

  const cases: Array<[string, string, unknown?]> = [
    ["/api/donation-requests/mine", "GET"],
    ["/api/donation-requests", "GET"],
    ["/api/donation-requests", "POST", {}],
    ["/api/donation-requests/507f1f77bcf86cd799439011", "GET"],
    ["/api/donation-requests/507f1f77bcf86cd799439011", "PATCH", {}],
    ["/api/donation-requests/507f1f77bcf86cd799439011", "DELETE"],
    ["/api/donation-requests/507f1f77bcf86cd799439011/status", "PATCH", { status: "done" }],
    [
      "/api/donation-requests/507f1f77bcf86cd799439011/confirm-donation",
      "POST",
    ],
  ];

  for (const [path, method, body] of cases) {
    const result = await request(path, method, body);
    assert.equal(result.status, 401, `${method} ${path}`);
  }
});

test("funding and dashboard endpoints require authentication", async () => {
  const fundingList = await request("/api/fundings");
  assert.equal(fundingList.status, 401);

  const createFunding = await request("/api/fundings", "POST", {
    amount: 100,
    provider: "stripe",
  });
  assert.equal(createFunding.status, 401);

  const stats = await request("/api/dashboard/stats");
  assert.equal(stats.status, 401);
});

test("unknown API routes return a consistent 404 response", async () => {
  const result = await request("/api/not-a-route");
  assert.equal(result.status, 404);
  assert.equal(result.body.success, false);
});

test("Better Auth route is isolated and reports unavailable configuration", async () => {
  const result = await request("/api/auth/better/get-session");
  assert.equal(result.status, 503);
  assert.equal(result.body.success, false);
});
