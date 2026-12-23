import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { env } from "../config/env";
import { AppError } from "./app-error";

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derivedKey = (await scrypt(password, salt, KEY_LENGTH)) as Buffer;
  return `scrypt$${salt}$${derivedKey.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algorithm, salt, hash] = stored.split("$");
  if (algorithm !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = (await scrypt(password, salt, expected.length)) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

interface TokenPayload {
  sub: string;
  iat: number;
  exp: number;
}

function jwtSecret(): string {
  if (env.jwtSecret.length < 32) {
    throw new AppError(500, "JWT_SECRET must be configured with at least 32 characters.");
  }
  return env.jwtSecret;
}

export function assertJwtConfiguration(): void {
  jwtSecret();
  if (!Number.isSafeInteger(env.jwtExpiresInSeconds) || env.jwtExpiresInSeconds < 1) {
    throw new AppError(500, "JWT_EXPIRES_IN_SECONDS must be a positive integer.");
  }
}

export function createAccessToken(userId: string): string {
  assertJwtConfiguration();
  const issuedAt = Math.floor(Date.now() / 1000);
  const payload: TokenPayload = {
    sub: userId,
    iat: issuedAt,
    exp: issuedAt + env.jwtExpiresInSeconds,
  };
  const header = encode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = encode(JSON.stringify(payload));
  const signature = sign(`${header}.${body}`);
  return `${header}.${body}.${signature}`;
}

export function verifyAccessToken(token: string): string {
  assertJwtConfiguration();
  const parts = token.split(".");
  if (parts.length !== 3) throw new AppError(401, "Invalid access token.");

  const [headerPart, payloadPart, signature] = parts;
  if (!headerPart || !payloadPart || !signature) {
    throw new AppError(401, "Invalid access token.");
  }

  let header: { alg?: string };
  let payload: Partial<TokenPayload>;
  try {
    header = JSON.parse(decode(headerPart)) as { alg?: string };
    payload = JSON.parse(decode(payloadPart)) as Partial<TokenPayload>;
  } catch {
    throw new AppError(401, "Invalid access token.");
  }

  if (header.alg !== "HS256" || !safeSignatureMatch(sign(`${headerPart}.${payloadPart}`), signature)) {
    throw new AppError(401, "Invalid access token.");
  }
  if (
    typeof payload.sub !== "string" ||
    typeof payload.exp !== "number" ||
    payload.exp <= Math.floor(Date.now() / 1000)
  ) {
    throw new AppError(401, "Access token is expired or invalid.");
  }
  return payload.sub;
}

function sign(input: string): string {
  return createHmac("sha256", jwtSecret()).update(input).digest("base64url");
}

function safeSignatureMatch(expected: string, actual: string): boolean {
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(actual);
  return expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer);
}

function encode(value: string): string {
  return Buffer.from(value).toString("base64url");
}

function decode(value: string): string {
  return Buffer.from(value, "base64url").toString("utf8");
}
