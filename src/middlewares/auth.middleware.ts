import type { RequestHandler } from "express";
import { UserModel } from "../models/user.model";
import { isDatabaseConnected } from "../config/database";
import { AppError } from "../utils/app-error";
import { verifyAccessToken } from "../utils/crypto";
import { env } from "../config/env";

async function verifyBetterAuthJwt(token: string): Promise<string> {
  if (!env.betterAuthSecret) throw new AppError(401, "Authentication is required.");
  const jose = await import("jose");
  const jwks = jose.createRemoteJWKSet(
    new URL(`${env.betterAuthUrl}${env.betterAuthBasePath}/jwks`),
  );
  const { payload } = await jose.jwtVerify(token, jwks, {
    issuer: env.betterAuthUrl,
    audience: env.betterAuthUrl,
  });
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

    let userId: string;
    try {
      userId = verifyAccessToken(match[1]);
    } catch (legacyError) {
      try {
        userId = await verifyBetterAuthJwt(match[1]);
      } catch {
        throw legacyError;
      }
    }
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
