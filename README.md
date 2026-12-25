# CrimsonCare API

Express, TypeScript, and MongoDB API for the CrimsonCare blood donation application.

## Setup

1. Install dependencies with `npm ci`.
2. Copy `.env.example` to `.env`.
3. Configure `MONGODB_URI`, `MONGODB_DB_NAME`, `JWT_SECRET`,
   `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and `CLIENT_ORIGIN`.
4. Point `MONGODB_URI` at a disposable development database before starting
   the application.
5. Run `npm run dev`.

The API listens on port `5000` by default. Liveness check:
`GET /api/health`. Readiness check: `GET /api/health/ready`; it returns `503`
until both MongoDB and Better Auth have initialized.

## Commands

- `npm run dev` - run with TypeScript watch mode.
- `npm run build` - compile TypeScript into `dist/`.
- `npm start` - start the compiled server.
- `npm run lint` - lint server source.
- `npm run typecheck` - check TypeScript without emitting output.
- `npm test` - run HTTP endpoint smoke tests.
- `npm run test:auth-spike` - run isolated Better Auth/MongoDB compatibility
  tests using a disposable in-memory replica set.

## API Endpoints

All responses use `{ "success": boolean, "data"?: ..., "message"?: ... }`.
Private routes require `Authorization: Bearer <JWT>`. Role and account status
are loaded from MongoDB for every authenticated request.

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | Public | Legacy-compatible donor registration |
| POST | `/api/auth/login` | Public | Legacy-compatible login and HMAC-SHA256 JWT |
| Better Auth routes | `/api/auth/better/*` | Public/Session | Better Auth email/password, session, and JWT/JWKS |
| GET | `/api/auth/me` | Authenticated | Return current identity |
| GET | `/api/users/me` | Authenticated | Read own profile |
| PATCH | `/api/users/me` | Authenticated | Update own profile (email is immutable) |
| GET | `/api/users` | Admin | List users with status/role filters and pagination |
| PATCH | `/api/users/:id/status` | Admin | Block or unblock a user |
| PATCH | `/api/users/:id/role` | Admin | Change a user's role |
| GET | `/api/donors/search` | Public | Search active donor profiles |
| GET | `/api/donation-requests/public` | Public | List pending requests |
| GET | `/api/donation-requests/mine` | Donor/Admin | List own requests |
| GET | `/api/donation-requests` | Admin/Volunteer | List all requests |
| POST | `/api/donation-requests` | Authenticated | Create a pending request |
| GET | `/api/donation-requests/:id` | Authenticated | Read request details |
| PATCH | `/api/donation-requests/:id` | Owner/Admin | Edit a pending request |
| DELETE | `/api/donation-requests/:id` | Owner/Admin | Delete a non-in-progress request |
| POST | `/api/donation-requests/:id/confirm-donation` | Authenticated | Assign donor and move pending to in-progress |
| PATCH | `/api/donation-requests/:id/status` | Donor/Admin/Volunteer | Complete or cancel an in-progress request |
| GET | `/api/fundings` | Authenticated | List verified funding records |
| POST | `/api/fundings` | Authenticated | Create pending funding record |
| GET | `/api/dashboard/stats` | Authenticated | Read role-aware dashboard totals |

List routes support `page` (default `1`) and `limit` (default `10`, maximum
`100`). Donation and user lists support their documented `status` and `role`
filters.

## Deployment

The Render blueprint is in `render.yaml`. Create the service from the `server`
directory and set its environment variables in Render. In particular,
`MONGODB_URI` must reference a dedicated staging database,
`MONGODB_DB_NAME` must explicitly name that database, `BETTER_AUTH_URL` must
be the public Render service URL, and `CLIENT_ORIGIN` must be the deployed
Vercel client origin. Set fresh, private values for `BETTER_AUTH_SECRET` and
`JWT_SECRET`; never put them in the client or source control. The blueprint
does not contain credentials and has not been deployed.

## Security and Current Scope

- Passwords are hashed using Node's built-in `scrypt`.
- Better Auth uses its MongoDB adapter and JWT plugin; Express verifies JWTs
  against the Better Auth JWKS. The legacy HMAC-SHA256 API token path remains
  available during the compatibility phase.
- User role and blocked status are rechecked against MongoDB on authenticated
  requests.
- Registration never accepts a role or status from the client.
- Password hashes are excluded from API responses and standard model queries.
- CORS allows the configured client origin; secrets belong only in `.env`.
- Funding creation records a pending payment only. Payment provider checkout
  and verified payment webhooks are not implemented in this backend setup step;
  pending records are not included in funding totals.

## Packages

- `express` - HTTP server and API routing.
- `mongoose` - MongoDB models, queries, validation, and indexes.
- `cors` - allow the configured frontend origin.
- `helmet` - common HTTP security headers.
- `dotenv` - load local environment configuration.
- `tsx` - run TypeScript during development without a separate build step.
- `typescript`, `eslint`, `typescript-eslint` - type checking and linting.

## Tests

The smoke tests exercise every declared HTTP route, validation, unauthenticated
access control, token/password helpers, the health response, and 404 handling.
Without a running MongoDB instance, valid database-backed requests are expected
to return `503 Database is unavailable`; a MongoDB-backed integration run is
needed to verify successful persistence flows.
