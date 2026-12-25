import type { RequestHandler } from "express";
import { UserModel } from "../models/user.model";
import { isDatabaseConnected } from "../config/database";
import { AppError } from "../utils/app-error";
import { env } from "../config/env";

async function loadRemoteJwks(url: string) {
  const jose = await import("jose");
  return jose.createRemoteJWKSet(new URL(url));
}

let cachedJwks: {
  url: string;
  getKey: Awaited<ReturnType<typeof loadRemoteJwks>>;
} | null = null;

export async function verifyBetterAuthToken(token: string): Promise<string> {
  const jose = await import("jose");
  const jwksUrl = `${env.betterAuthUrl}${env.betterAuthBasePath}/jwks`;
  if (!cachedJwks || cachedJwks.url !== jwksUrl) {
    cachedJwks = {
      url: jwksUrl,
      getKey: await loadRemoteJwks(jwksUrl),
    };
  }

  let payload: Awaited<ReturnType<typeof jose.jwtVerify>>["payload"];
  try {
    ({ payload } = await jose.jwtVerify(token, cachedJwks.getKey, {
      issuer: env.betterAuthUrl,
      audience: env.betterAuthUrl,
    }));
  } catch {
    throw new AppError(401, "Authentication token is invalid.");
  }

  if (typeof payload.sub !== "string" || payload.sub.length === 0) {
    throw new AppError(401, "Authentication token is invalid.");
  }
  return payload.sub;
}

export const requireAuth: RequestHandler = async (request, _response, next) => {
  try {
    const header = request.header("authorization");
    const match = header?.match(/^Bearer\s+(.+)$/i);
    if (!match?.[1]) throw new AppError(401, "Authentication is required.");

    const userId = await verifyBetterAuthToken(match[1]);
    if (!isDatabaseConnected()) throw new AppError(503, "Database is unavailable.");

    const user = await UserModel.findById(userId).select("name email role status").lean();
    if (!user) throw new AppError(401, "The account for this token no longer exists.");
    if (user.status !== "active") throw new AppError(403, "This account is blocked.");

    request.authUser = {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
    };
    next();
  } catch (error) {
    next(error);
  }
};

export function requireRoles(...roles: string[]): RequestHandler {
  return (request, _response, next) => {
    if (!request.authUser) {
      next(new AppError(401, "Authentication is required."));
      return;
    }
    if (!roles.includes(request.authUser.role)) {
      next(new AppError(403, "You do not have permission to perform this action."));
      return;
    }
    next();
  };
}

export const requireAdmin = requireRoles("admin");
export const requireAdminOrVolunteer = requireRoles("admin", "volunteer");
