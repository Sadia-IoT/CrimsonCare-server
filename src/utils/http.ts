import mongoose from "mongoose";
import { isDatabaseConnected } from "../config/database";
import { AppError } from "./app-error";

export function assertDatabaseReady(): void {
  if (!isDatabaseConnected()) throw new AppError(503, "Database is unavailable.");
}

export function parseObjectId(value: string | string[] | undefined, label = "id"): mongoose.Types.ObjectId {
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) {
    throw new AppError(400, `${label} is invalid.`);
  }
  return new mongoose.Types.ObjectId(value);
}

export function safeUser<T extends { passwordHash?: unknown; __v?: unknown }>(
  user: T,
): Omit<T, "passwordHash" | "__v"> {
  const safe = { ...user };
  delete safe.passwordHash;
  delete safe.__v;
  return safe;
}

export function paginationMeta(total: number, page: number, limit: number) {
  return { page, limit, total, pages: Math.ceil(total / limit) };
}

export function assertOnlyKeys(body: Record<string, unknown>, allowed: readonly string[]): void {
  const unexpected = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unexpected.length > 0) {
    throw new AppError(400, `Unsupported field(s): ${unexpected.join(", ")}.`);
  }
}
