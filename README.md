# CrimsonCare API

Express + TypeScript + MongoDB/Mongoose backend for CrimsonCare, a blood
donation platform that connects donors, volunteers, and administrators.

- **Server repository:** `server/` (this directory)
- **Client repository:** `client/` (Next.js App Router frontend)
- **Live API URL:** not deployed yet (see [Deployment](#deployment))

## Purpose

CrimsonCare lets people register as donors, publish blood donation requests,
respond to requests as a donor, and coordinate safely with role-based access:

- **Admin** manages all users, donation requests, contact messages, and
  content.
- **Donor** registers, searches donors, views/responds to requests, manages
  their own requests, and maintains their profile.
- **Volunteer** creates and manages their own requests and, on the all-requests
  page, can only view/filter requests and update an in-progress request to
  `done` or `canceled`.

## Key Features

- **Authentication:** Better Auth (email + password, no email verification) with
  the MongoDB adapter, scrypt password hashing, JWT plugin, and JWKS endpoint.
  The API verifies Bearer JWTs against the Better Auth JWKS only; there is no
  legacy custom JWT or registration/login path.
- **Registration & profiles:** name, email, required ImageBB avatar, blood
  group, district, upazila, password, confirm password. New accounts default to
  `donor` / `active`. Email is immutable in the profile; role/status are never
  accepted from the client on registration.
- **Role + status enforcement:** role and account status are reloaded from
  MongoDB on every authenticated request; blocked accounts are rejected and
  their Better Auth sessions are revoked on block.
- **Bangladesh locations:** bundled 64-district / 497-upazila dataset with
  case-insensitive canonical resolution. Only real district/upazila pairs are
  accepted.
- **Donation requests:** create, read, update, delete, status lifecycle
  (`pending -> inprogress -> done | canceled`), and donor confirmation. Only
  donors may confirm a donation; only pending requests can be edited; only
  in-progress requests can be marked done/canceled; done/canceled are terminal.
  Requester/donor contact details are only returned to participants and admins.
- **Admin & staff APIs:** user list/block/role changes; all-request listing;
  dashboard statistics (total donors, verified funding total, total requests,
  request status counts, six-month request trend).
- **Funding:** SSLCommerz hosted checkout. Payment records are created as
  `pending`; only a server-to-server validator response (`VALID`/`VALIDATED`
  with matching `tran_id`, amount, currency, and `store_id` when returned) can
  atomically mark a record `succeeded`. Callback payloads are untrusted;
  callbacks trigger server verification. Duplicate verification is idempotent.
  Amounts are stored and processed as integer minor units (BDT poisha).
- **Avatar uploads:** the client sends a validated PNG/JPG/WebP data URL to the
  server; the server uploads it to ImageBB with the server-side API key and
  returns the hosted URL.
- **Contact messages:** stored in MongoDB, admin-listable, rate limited.
- **AI donation assistant:** server-side provider call with a medical-safety
  system prompt, a required disclaimer, timeout/error handling, and rate
  limiting. No mock answers.
- **Security & validation:** Helmet, CORS restricted to `CLIENT_ORIGIN`, JSON
  body limits, per-route rate limits, strict request field allowlists, central
  error handler, password hashes excluded from responses.

## Main npm Packages

- `express` - HTTP server and routing
- `mongoose` + `mongodb` - data models and Better Auth MongoDB adapter
- `better-auth` + `@better-auth/mongo-adapter` - authentication and JWT/JWKS
- `jose` - remote JWKS verification
- `cors`, `helmet`, `express-rate-limit` - API security
- `dotenv` - environment configuration
- `tsx`, `typescript`, `eslint`, `typescript-eslint` - tooling
- Dev/test: `mongodb-memory-server` for isolated integration tests

## Setup

1. Install dependencies: `npm ci`
2. Copy `.env.example` to `.env` and fill in owner-configured values.
3. Use a disposable/staging database for `MONGODB_URI` +
   `MONGODB_DB_NAME` until you are ready to create the admin.
4. Run `npm run dev`.

The API listens on `PORT` (default `5000`).

### Environment variables

All variables are documented in `.env.example` (placeholder values only; no
real secrets are committed). The server reads:

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (default `5000`) |
| `NODE_ENV` | `development` or `production` (secure cookies in production) |
| `MONGODB_URI` | MongoDB/Atlas connection string |
| `MONGODB_DB_NAME` | Explicit database name (default `crimsoncare`) |
| `CLIENT_ORIGIN` | Exact public frontend origin, used for CORS, Better Auth trusted origin, and payment redirects |
| `BETTER_AUTH_URL` | Public origin of this server (no path, no trailing slash) |
| `BETTER_AUTH_SECRET` | Random secret of at least 32 characters |
| `BETTER_AUTH_BASE_PATH` | Better Auth mount path (default `/api/auth/better`) |
| `IMGBB_API_KEY`, `IMGBB_API_URL` | ImageBB upload credentials/endpoint |
| `AI_API_KEY`, `AI_API_URL`, `AI_MODEL` | OpenAI-compatible chat completions provider |
| `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD` | SSLCommerz store credentials |
| `SSLCOMMERZ_API_URL`, `SSLCOMMERZ_VALIDATOR_URL` | SSLCommerz checkout and validator endpoints (default sandbox URLs) |

`JWT_SECRET`, `JWT_EXPIRES_IN`, and `AUTH_SPIKE_MODE` are no longer used.

## Admin account

Registration always creates `donor` / `active` accounts. To create an admin,
register normally and then edit the user in MongoDB (for example with
`mongosh` or Atlas Data Explorer):

```js
db.users.updateOne(
  { email: "admin@example.com" },
  { $set: { role: "admin", status: "active" } }
);
```

Then sign in again with that account. Never commit admin credentials.

## Commands

- `npm run dev` - TypeScript watch mode (`tsx watch src/index.ts`)
- `npm run lint` - ESLint with zero warnings allowed
- `npm run typecheck` - `tsc --noEmit`
- `npm test` - API smoke tests + isolated MongoDB integration tests
- `npm run test:auth-spike` - Better Auth / MongoDB compatibility tests
- `npm run build` - compile to `dist/`
- `npm start` - run the compiled server

`npm test` starts an in-memory MongoDB replica set through
`mongodb-memory-server`; it does not read or write your configured database.
The AI, ImageBB, and SSLCommerz providers are replaced with local mock HTTP
servers in the integration suite, so no external network calls or real
payments occur.

## API Overview

Responses use `{ "success": boolean, "data"?: ..., "message"?: ..., "pagination"?: ... }`.
Private routes require `Authorization: Bearer <JWT>` obtained from the Better
Auth client after signing in. List routes accept `page` and `limit` (max 100).

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/health` | Public | Liveness |
| GET | `/api/health/ready` | Public | Readiness (MongoDB + Better Auth) |
| * | `/api/auth/better/*` | Public/session | Better Auth sign-up, sign-in, session, sign-out, JWT token, JWKS |
| GET | `/api/locations/districts` | Public | 64 districts |
| GET | `/api/locations/districts/:districtId/upazilas` | Public | Upazilas for a district |
| POST | `/api/uploads/avatar` | Public (rate limited) | Validate image data URL and upload to ImageBB |
| POST | `/api/contact` | Public (rate limited) | Submit contact message |
| GET | `/api/contact` | Admin | List contact messages |
| GET | `/api/donors/search` | Public | Search active donors by blood group + valid district/upazila pair |
| GET | `/api/users/me` | Authenticated | Own profile |
| PATCH | `/api/users/me` | Authenticated | Update name/avatar/blood group/location (email immutable) |
| GET | `/api/users` | Admin | List users (`status`, `role`, pagination) |
| PATCH | `/api/users/:id/status` | Admin | Block/unblock a user |
| PATCH | `/api/users/:id/role` | Admin | Change a user's role |
| GET | `/api/donation-requests/public` | Public | Pending requests, summary fields only |
| GET | `/api/donation-requests/mine` | Authenticated | Own requests (`status`, pagination) |
| GET | `/api/donation-requests` | Admin/Volunteer | All requests (`status`, pagination) |
| POST | `/api/donation-requests` | Authenticated | Create a pending request |
| GET | `/api/donation-requests/:id` | Authenticated | Request details (contacts only for participants/admin) |
| PATCH | `/api/donation-requests/:id` | Owner (donor/volunteer) or Admin | Edit a pending request |
| DELETE | `/api/donation-requests/:id` | Owner (donor/volunteer) or Admin | Delete a non-in-progress request |
| POST | `/api/donation-requests/:id/confirm-donation` | Donor | Claim pending request atomically (`pending -> inprogress`) |
| PATCH | `/api/donation-requests/:id/status` | Owner donor, Admin, Volunteer | `inprogress -> done | canceled` |
| GET | `/api/fundings` | Authenticated | Verified (`succeeded`) funding list + summary |
| POST | `/api/fundings` | Authenticated | Create a pending funding record and SSLCommerz checkout session |
| POST | `/api/fundings/success` | SSLCommerz callback | Verify `val_id` server-side, mark succeeded, redirect to client |
| POST | `/api/fundings/fail` | SSLCommerz callback | Mark pending as failed and redirect |
| POST | `/api/fundings/cancel` | SSLCommerz callback | Mark pending as canceled and redirect |
| POST | `/api/fundings/ipn` | SSLCommerz IPN | Verify `val_id` server-side and acknowledge |
| GET | `/api/dashboard/stats` | Authenticated | Role-aware dashboard statistics |
| POST | `/api/chatbot` | Public (rate limited) | Donation information assistant |

### Payment callback URLs

`POST /api/fundings` sends SSLCommerz these server URLs built from
`BETTER_AUTH_URL`: `/api/fundings/success`, `/api/fundings/fail`,
`/api/fundings/cancel`, and `/api/fundings/ipn`. After verification the browser
is redirected to `${CLIENT_ORIGIN}/funding?payment=success|failed|canceled`.
Callback fields never directly mark a payment as succeeded, and failed or
canceled checkouts can still become `succeeded` if the provider later confirms
a valid payment for the same transaction.

## Local verification

```powershell
npm run lint
npx tsc --noEmit
npm test
npm run test:auth-spike
npm run build
```

## Deployment (Render + MongoDB Atlas staging)

No Render service or Atlas cluster has been created or verified in this
session. These are the steps for the owner to configure a staging environment
without sharing secrets in chat:

1. Create a dedicated **staging** MongoDB Atlas cluster/database user and copy
   its connection string. Never point staging at production data.
2. Create a Render Blueprint/Web Service from this repository (`render.yaml`
   at the repository root). Leave Root Directory blank, use Build Command
   `npm ci --include=dev && npm run build` (build tools live in
   `devDependencies`, which npm would otherwise omit because
   `NODE_ENV=production` is set), Start Command `npm start`, Health Check Path
   `/api/health/ready`, and Runtime Node.
3. In Render's Environment tab set `NODE_ENV=production`,
   `MONGODB_URI`, `MONGODB_DB_NAME`, `BETTER_AUTH_URL` (the Render HTTPS
   origin), `CLIENT_ORIGIN` (the Vercel HTTPS origin), `BETTER_AUTH_SECRET`
   (fresh random value), `IMGBB_API_KEY`, `AI_API_KEY` + provider settings,
   and `SSLCOMMERZ_*` sandbox credentials. Keep `BETTER_AUTH_BASE_PATH` at
   `/api/auth/better`.
4. Deploy and confirm `GET https://<render-host>/api/health/ready` returns
   ready.
5. In SSLCommerz sandbox, ensure IPN/callback reachability is allowed for the
   Render host. Production cookies are `Secure` + `SameSite=None`, so both
   client and API must be HTTPS.
6. Register the first account through the client, promote it to `admin` in
   Atlas, and verify sign-in, role dashboards, requests, donor search, funding
   sandbox, and the chatbot on the deployed origins.

## Tests

- `tests/api.test.ts` (18 tests): HTTP smoke tests for health/readiness, route
  protection, validation, removed legacy auth routes, chatbot/provider
  configuration errors, per-client rate limiting behind the single Render proxy
  hop, funding amount helpers, and 404 handling with no database connection.
- `tests/integration.test.ts` (8 tests): starts an in-memory MongoDB replica
  set and runs the real Express app + Better Auth. Covers registration/profile
  immutability/avatar/location rules, blocked accounts, role permissions and
  request lifecycle (including concurrent donor claim), donor search, contact
  messages, mocked ImageBB/AI providers, mocked SSLCommerz checkout and
  verification (mismatch, replay/idempotency, forged fail callback), and
  dashboard statistics.
- `tests/better-auth-spike.test.ts` (8 tests): Better Auth MongoDB adapter,
  JWT/JWKS, scrypt compatibility, and cookie/session behavior in an isolated
  in-memory replica set.

## Status & Known Gaps

Verified in this workspace: lint, typecheck, build, all automated tests above.
Not yet verified: a deployed Render/Atlas staging environment, real ImageBB
upload, real AI provider response, and real SSLCommerz sandbox checkout/IPN
(no provider credentials were configured in this session).
