# CrimsonCare API

Express, TypeScript, and MongoDB API for the CrimsonCare blood donation application.

## Setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env`.
3. Configure `MONGODB_URI`, `JWT_SECRET` (at least 32 characters), and `CLIENT_ORIGIN`.
4. Start MongoDB, then run `npm run dev`.

The API listens on port `5000` by default. Health check: `GET /api/health`.

## Commands

- `npm run dev` - run with TypeScript watch mode.
- `npm run build` - compile TypeScript into `dist/`.
- `npm start` - start the compiled server.
- `npm run lint` - lint server source.
- `npm run typecheck` - check TypeScript without emitting output.
- `npm test` - run HTTP endpoint smoke tests.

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

## Security and Current Scope

- Passwords are hashed using Node's built-in `scrypt`.
- Access tokens use HMAC-SHA256 with `JWT_SECRET`; user role and blocked status
  are rechecked against MongoDB on authenticated requests.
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
