import { env } from "../config/env";
import { AppError } from "../utils/app-error";

const ALLOWED_MIME_TYPES = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
]);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

export function parseAvatarDataUrl(value: unknown): { mimeType: string; base64: string } {
  if (typeof value !== "string") {
    throw new AppError(400, "image is required and must be a data URL string.");
  }
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(value.trim());
  if (!match?.[1] || !match[2]) {
    throw new AppError(400, "Upload a PNG, JPG, or WebP image.");
  }
  const mimeType = match[1];
  const base64 = match[2].replace(/\s+/g, "");
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new AppError(400, "Upload a PNG, JPG, or WebP image.");
  }
  const byteLength = Buffer.byteLength(base64, "base64");
  if (byteLength === 0) throw new AppError(400, "The selected image is empty.");
  if (byteLength > MAX_AVATAR_BYTES) {
    throw new AppError(400, "Avatar images must be 5 MB or smaller.");
  }
  return { mimeType, base64 };
}

function imagebbEndpoint(): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(env.imgbbApiUrl);
  } catch {
    throw new AppError(503, "Avatar uploads are not configured correctly.");
  }
  const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (
    endpoint.username ||
    endpoint.password ||
    (endpoint.protocol !== "https:" && !isLoopback)
  ) {
    throw new AppError(503, "Avatar uploads must use an HTTPS ImageBB endpoint.");
  }
  return endpoint;
}

interface ImageBBResponse {
  success?: boolean;
  data?: {
    url?: unknown;
    display_url?: unknown;
  };
}

export async function uploadAvatarToImageBB(dataUrl: unknown): Promise<string> {
  const { base64 } = parseAvatarDataUrl(dataUrl);
  if (!env.imgbbApiKey) {
    throw new AppError(503, "Avatar uploads are not configured in this environment.");
  }
  const endpoint = imagebbEndpoint();
  endpoint.searchParams.set("key", env.imgbbApiKey);

  const form = new FormData();
  form.append("image", base64);

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new AppError(504, "The avatar upload service timed out. Please try again.");
    }
    throw new AppError(502, "The avatar upload service is temporarily unavailable.");
  }

  if (!response.ok) {
    throw new AppError(502, "The avatar image could not be uploaded.");
  }

  let payload: ImageBBResponse;
  try {
    payload = (await response.json()) as ImageBBResponse;
  } catch {
    throw new AppError(502, "The avatar upload service returned an invalid response.");
  }

  const imageUrl =
    payload.success === true && typeof payload.data?.url === "string"
      ? payload.data.url
      : payload.success === true && typeof payload.data?.display_url === "string"
        ? payload.data.display_url
        : "";
  if (!imageUrl) {
    throw new AppError(502, "The avatar upload service did not return an image URL.");
  }
  try {
    const parsed = new URL(imageUrl);
    if (parsed.protocol !== "https:" || !["i.ibb.co", "ibb.co"].includes(parsed.hostname)) {
      throw new Error("Unexpected ImageBB host");
    }
  } catch {
    throw new AppError(502, "The avatar upload service returned an invalid image URL.");
  }
  return imageUrl;
}
