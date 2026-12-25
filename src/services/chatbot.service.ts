import { env } from "../config/env";
import { AppError } from "../utils/app-error";

const systemMessage = [
  "You are CrimsonCare's blood donation information assistant.",
  "Answer only general questions about donation eligibility guidance, preparation, the donation process, aftercare, and common FAQs.",
  "Do not diagnose, assess an individual's personal eligibility, recommend treatment, or guarantee safety.",
  "For personal health concerns, advise the user to contact a qualified healthcare professional or blood center.",
  "Keep answers concise, practical, and compassionate. Do not request identifying or sensitive personal information.",
  "State that your information is general and not a substitute for medical advice.",
].join(" ");

export const CHATBOT_DISCLAIMER =
  "This is general blood donation information, not personalized medical advice. Please consult a qualified healthcare professional about your own eligibility.";

interface ProviderResponse {
  choices?: Array<{ message?: { content?: unknown } }>;
}

function getProviderEndpoint(): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(env.aiApiUrl);
  } catch {
    throw new AppError(503, "The information assistant endpoint is not configured correctly.");
  }

  const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (
    endpoint.username ||
    endpoint.password ||
    (endpoint.protocol !== "https:" && !isLoopback)
  ) {
    throw new AppError(503, "The information assistant endpoint must use HTTPS.");
  }
  return endpoint;
}

export async function answerDonationQuestion(question: string): Promise<string> {
  if (!env.aiApiKey) {
    throw new AppError(503, "The information assistant is not configured in this environment.");
  }

  const endpoint = getProviderEndpoint();
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.aiApiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: env.aiModel,
        messages: [
          { role: "system", content: systemMessage },
          { role: "user", content: question },
        ],
        temperature: 0.3,
        max_tokens: 350,
      }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new AppError(504, "The information assistant timed out. Please try again.");
    }
    if (error instanceof TypeError) {
      throw new AppError(502, "The information assistant is temporarily unavailable.");
    }
    throw error;
  }

  if (!response.ok) {
    if (response.status === 429 || response.status >= 500) {
      throw new AppError(503, "The information assistant is busy right now. Please try again shortly.");
    }
    throw new AppError(502, "The information assistant could not answer right now.");
  }

  let payload: ProviderResponse;
  try {
    payload = (await response.json()) as ProviderResponse;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new AppError(502, "The information assistant returned an invalid response.");
    }
    throw error;
  }

  const answer = payload.choices?.[0]?.message?.content;
  if (typeof answer !== "string" || answer.trim().length === 0) {
    throw new AppError(502, "The information assistant returned an invalid response.");
  }
  const trimmed = answer.trim();
  if (trimmed.length > 8000) {
    throw new AppError(502, "The information assistant returned an invalid response.");
  }
  return trimmed.includes("not personalized medical advice")
    ? trimmed
    : `${trimmed}\n\n${CHATBOT_DISCLAIMER}`;
}
