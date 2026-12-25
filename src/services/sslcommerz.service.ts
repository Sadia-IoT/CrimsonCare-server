import { env } from "../config/env";
import { AppError } from "../utils/app-error";

export interface SslcommerzCheckoutInput {
  transactionId: string;
  amountMinor: number;
  currency: string;
  customerName: string;
  customerEmail: string;
}

export interface SslcommerzVerification {
  status: "VALID" | "VALIDATED";
  transactionId: string;
  amountMinor: number;
  currency: string;
  bankTransactionId: string | null;
}

interface SslcommerzCreateResponse {
  status?: unknown;
  GatewayPageURL?: unknown;
  sessionkey?: unknown;
}

interface SslcommerzValidationResponse {
  status?: unknown;
  tran_id?: unknown;
  amount?: unknown;
  currency?: unknown;
  bank_tran_id?: unknown;
  store_id?: unknown;
}

export function formatMinorAmount(minor: number): string {
  const whole = Math.floor(minor / 100);
  const fraction = String(minor % 100).padStart(2, "0");
  return `${whole}.${fraction}`;
}

export function parseDecimalAmountToMinor(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match?.[1]) return null;
  const minor = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0") || "0");
  return Number.isSafeInteger(minor) ? minor : null;
}

export function isSslcommerzConfigured(): boolean {
  return Boolean(
    env.sslcommerzStoreId &&
      env.sslcommerzStorePassword &&
      env.sslcommerzApiUrl &&
      env.sslcommerzValidatorUrl &&
      env.betterAuthUrl &&
      env.clientOrigin,
  );
}

function assertConfigured(): void {
  if (!isSslcommerzConfigured()) {
    throw new AppError(
      503,
      "Online funding payments are not configured in this environment.",
    );
  }
}

function parseProviderUrl(raw: string, label: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError(503, `${label} is not configured correctly.`);
  }
  const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || (url.protocol !== "https:" && !isLoopback)) {
    throw new AppError(503, `${label} must use HTTPS.`);
  }
  return url;
}

async function postForm(url: URL, params: URLSearchParams): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: params.toString(),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new AppError(504, "The payment provider timed out. Please try again.");
    }
    throw new AppError(502, "The payment provider is temporarily unavailable.");
  }

  if (!response.ok) {
    throw new AppError(502, "The payment provider could not process the request.");
  }

  try {
    const payload = (await response.json()) as unknown;
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      throw new Error("Invalid provider payload");
    }
    return payload as Record<string, unknown>;
  } catch {
    throw new AppError(502, "The payment provider returned an invalid response.");
  }
}

export async function createSslcommerzSession(
  input: SslcommerzCheckoutInput,
): Promise<{ gatewayUrl: string; sessionKey: string | null }> {
  assertConfigured();
  const apiUrl = parseProviderUrl(env.sslcommerzApiUrl, "SSLCommerz API URL");
  const serverBase = env.betterAuthUrl.replace(/\/+$/, "");

  const params = new URLSearchParams({
    store_id: env.sslcommerzStoreId,
    store_passwd: env.sslcommerzStorePassword,
    total_amount: formatMinorAmount(input.amountMinor),
    currency: input.currency,
    tran_id: input.transactionId,
    success_url: `${serverBase}/api/fundings/success`,
    fail_url: `${serverBase}/api/fundings/fail`,
    cancel_url: `${serverBase}/api/fundings/cancel`,
    ipn_url: `${serverBase}/api/fundings/ipn`,
    shipping_method: "NO",
    product_name: "CrimsonCare community funding",
    product_category: "Donation",
    product_profile: "general",
    cus_name: input.customerName,
    cus_email: input.customerEmail,
    cus_add1: "Dhaka",
    cus_city: "Dhaka",
    cus_country: "Bangladesh",
    cus_phone: "01000000000",
  });

  const payload = (await postForm(apiUrl, params)) as SslcommerzCreateResponse;
  if (payload.status !== "SUCCESS" || typeof payload.GatewayPageURL !== "string") {
    throw new AppError(502, "The payment provider could not start the checkout session.");
  }

  let gatewayUrl: URL;
  try {
    gatewayUrl = parseProviderUrl(payload.GatewayPageURL, "Payment gateway URL");
  } catch {
    throw new AppError(502, "The payment provider returned an invalid checkout URL.");
  }

  return {
    gatewayUrl: gatewayUrl.toString(),
    sessionKey: typeof payload.sessionkey === "string" ? payload.sessionkey : null,
  };
}

export async function verifySslcommerzPayment(valId: string): Promise<SslcommerzVerification> {
  assertConfigured();
  const validatorUrl = parseProviderUrl(env.sslcommerzValidatorUrl, "SSLCommerz validator URL");
  const params = new URLSearchParams({
    val_id: valId,
    store_id: env.sslcommerzStoreId,
    store_passwd: env.sslcommerzStorePassword,
    format: "json",
  });

  const payload = (await postForm(validatorUrl, params)) as SslcommerzValidationResponse;
  const status = payload.status;
  if (status !== "VALID" && status !== "VALIDATED") {
    throw new AppError(400, "Payment verification was not successful.");
  }
  if (payload.store_id !== undefined && String(payload.store_id) !== env.sslcommerzStoreId) {
    throw new AppError(400, "Payment verification did not match the configured merchant.");
  }
  if (typeof payload.tran_id !== "string" || payload.tran_id.trim().length === 0) {
    throw new AppError(400, "Payment verification did not include a transaction id.");
  }
  const amountMinor = parseDecimalAmountToMinor(payload.amount);
  if (amountMinor === null) {
    throw new AppError(400, "Payment verification returned an invalid amount.");
  }
  const currency = typeof payload.currency === "string" ? payload.currency.toUpperCase() : "";
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new AppError(400, "Payment verification returned an invalid currency.");
  }

  return {
    status,
    transactionId: payload.tran_id.trim(),
    amountMinor,
    currency,
    bankTransactionId:
      typeof payload.bank_tran_id === "string" && payload.bank_tran_id.trim().length > 0
        ? payload.bank_tran_id.trim()
        : null,
  };
}
