import { AppError } from "./app-error";

export type JsonRecord = Record<string, unknown>;

export function asRecord(value: unknown): JsonRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new AppError(400, "Request body must be a JSON object.");
  }
  return value as JsonRecord;
}

export function requiredString(
  body: JsonRecord,
  key: string,
  options: { min?: number; max?: number } = {},
): string {
  const value = body[key];
  if (typeof value !== "string") {
    throw new AppError(400, `${key} is required and must be a string.`);
  }

  const normalized = value.trim();
  if (normalized.length < (options.min ?? 1)) {
    throw new AppError(400, `${key} must contain at least ${options.min ?? 1} characters.`);
  }
  if (normalized.length > (options.max ?? 500)) {
    throw new AppError(400, `${key} must be no more than ${options.max ?? 500} characters.`);
  }
  return normalized;
}

export function optionalString(
  body: JsonRecord,
  key: string,
  options: { max?: number } = {},
): string | undefined {
  if (body[key] === undefined) return undefined;
  if (typeof body[key] !== "string") {
    throw new AppError(400, `${key} must be a string.`);
  }
  const value = (body[key] as string).trim();
  if (value.length > (options.max ?? 500)) {
    throw new AppError(400, `${key} must be no more than ${options.max ?? 500} characters.`);
  }
  return value;
}

export function enumValue<T extends string>(
  value: unknown,
  key: string,
  allowed: readonly T[],
): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new AppError(400, `${key} must be one of: ${allowed.join(", ")}.`);
  }
  return value as T;
}

export function validEmail(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new AppError(400, "A valid email address is required.");
  }
  return normalized;
}

export function validUrl(value: string, key: string): string {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Error("Unsupported protocol");
    }
    return url.toString();
  } catch {
    throw new AppError(400, `${key} must be a valid HTTP or HTTPS URL.`);
  }
}

const IMAGEBB_HOSTS = new Set(["i.ibb.co", "ibb.co"]);

/**
 * Avatars must come from ImageBB uploads, not arbitrary remote URLs.
 */
export function validImageBBUrl(value: string): string {
  const normalized = validUrl(value, "image");
  const hostname = new URL(normalized).hostname.toLowerCase();
  if (!IMAGEBB_HOSTS.has(hostname)) {
    throw new AppError(400, "Avatar images must be uploaded through ImageBB.");
  }
  return normalized;
}

export function validDate(value: unknown, key: string): Date {
  if (typeof value !== "string" && !(value instanceof Date)) {
    throw new AppError(400, `${key} must be a valid date.`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError(400, `${key} must be a valid date.`);
  }
  return date;
}

export function pagination(queryValue: unknown): {
  page: number;
  limit: number;
  skip: number;
} {
  const query = asRecord(queryValue);
  const page = parsePositiveInteger(query.page, 1, "page");
  const limit = parsePositiveInteger(query.limit, 10, "limit");
  if (limit > 100) throw new AppError(400, "limit cannot exceed 100.");
  return { page, limit, skip: (page - 1) * limit };
}

function parsePositiveInteger(value: unknown, fallback: number, key: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new AppError(400, `${key} must be a positive integer.`);
  }
  return parsed;
}

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export const USER_ROLES = ["admin", "donor", "volunteer"] as const;
export const USER_STATUSES = ["active", "blocked"] as const;
export const REQUEST_STATUSES = ["pending", "inprogress", "done", "canceled"] as const;
export const FUNDING_STATUSES = ["pending", "succeeded", "failed", "canceled"] as const;

export type BloodGroup = (typeof BLOOD_GROUPS)[number];
export type UserRole = (typeof USER_ROLES)[number];
export type UserStatus = (typeof USER_STATUSES)[number];
export type DonationStatus = (typeof REQUEST_STATUSES)[number];
