import { randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { env } from "../config/env";
import {
  FundingModel,
  MAX_FUNDING_MINOR,
  MIN_FUNDING_MINOR,
  type FundingDocument,
} from "../models/funding.model";
import {
  createSslcommerzSession,
  isSslcommerzConfigured,
  verifySslcommerzPayment,
} from "../services/sslcommerz.service";
import { AppError } from "../utils/app-error";
import { assertDatabaseReady, assertOnlyKeys, paginationMeta } from "../utils/http";
import { asRecord, pagination, requiredString } from "../utils/validation";

function createTransactionId(): string {
  return `CC${Date.now().toString(36).toUpperCase()}${randomBytes(5).toString("hex").toUpperCase()}`;
}

export async function listFunding(request: Request, response: Response): Promise<void> {
  const { page, limit, skip } = pagination(request.query);
  assertDatabaseReady();
  const match = { paymentStatus: "succeeded" as const };
  const [fundings, total, totals] = await Promise.all([
    FundingModel.find(match)
      .select("userName amountMinor currency fundingDate")
      .sort({ fundingDate: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    FundingModel.countDocuments(match),
    FundingModel.aggregate([
      { $match: match },
      { $group: { _id: null, totalMinor: { $sum: "$amountMinor" }, count: { $sum: 1 } } },
    ]),
  ]);
  response.status(200).json({
    success: true,
    data: fundings,
    pagination: paginationMeta(total, page, limit),
    summary: {
      totalMinor: totals[0]?.totalMinor ?? 0,
      count: totals[0]?.count ?? 0,
      currency: "BDT",
    },
  });
}

export async function createFundingCheckout(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  assertOnlyKeys(body, ["amountMinor"]);
  const amountMinor = body.amountMinor;
  if (
    typeof amountMinor !== "number" ||
    !Number.isSafeInteger(amountMinor) ||
    amountMinor < MIN_FUNDING_MINOR ||
    amountMinor > MAX_FUNDING_MINOR
  ) {
    throw new AppError(
      400,
      `amountMinor must be an integer between ${MIN_FUNDING_MINOR} and ${MAX_FUNDING_MINOR}.`,
    );
  }
  if (!isSslcommerzConfigured()) {
    throw new AppError(503, "Online funding payments are not configured in this environment.");
  }
  assertDatabaseReady();

  const transactionId = createTransactionId();
  const record = await FundingModel.create({
    userId: request.authUser!.id,
    userName: request.authUser!.name,
    transactionId,
    amountMinor,
    currency: "BDT",
    provider: "sslcommerz",
    paymentStatus: "pending",
    providerPaymentId: null,
    providerSessionId: null,
    fundingDate: null,
  });

  try {
    const session = await createSslcommerzSession({
      transactionId,
      amountMinor,
      currency: record.currency,
      customerName: request.authUser!.name,
      customerEmail: request.authUser!.email,
    });
    if (session.sessionKey) {
      await FundingModel.updateOne(
        { _id: record._id },
        { $set: { providerSessionId: session.sessionKey } },
      );
    }
    response.status(201).json({
      success: true,
      data: {
        transactionId,
        gatewayUrl: session.gatewayUrl,
        amountMinor,
        currency: record.currency,
      },
    });
  } catch (error) {
    await FundingModel.updateOne(
      { _id: record._id, paymentStatus: "pending" },
      { $set: { paymentStatus: "failed" } },
    );
    throw error;
  }
}

export async function completeVerifiedFunding(
  payload: Record<string, unknown>,
): Promise<FundingDocument> {
  assertDatabaseReady();
  const valId = requiredString(payload, "val_id", { max: 200 });
  const transactionId = requiredString(payload, "tran_id", { max: 100 });
  const record = await FundingModel.findOne({ transactionId });
  if (!record) throw new AppError(404, "Funding transaction was not found.");
  if (record.paymentStatus === "succeeded") return record;

  // Only the payment provider's server-to-server validation can mark a record
  // as succeeded. Callback payloads are untrusted and never change our state
  // on their own; a failed or canceled attempt can still succeed if a valid
  // provider-verified payment for the same transaction arrives later.
  const verification = await verifySslcommerzPayment(valId);
  if (verification.transactionId !== record.transactionId) {
    throw new AppError(400, "Payment verification did not match this transaction.");
  }
  if (
    verification.amountMinor !== record.amountMinor ||
    verification.currency !== record.currency
  ) {
    throw new AppError(400, "Payment verification amount or currency did not match.");
  }

  const updated = await FundingModel.findOneAndUpdate(
    { _id: record._id, paymentStatus: { $ne: "succeeded" } },
    {
      $set: {
        paymentStatus: "succeeded",
        providerPaymentId: valId,
        fundingDate: new Date(),
      },
    },
    { returnDocument: "after", runValidators: true },
  );
  if (updated) return updated;

  const latest = await FundingModel.findById(record._id);
  if (latest?.paymentStatus === "succeeded") return latest;
  throw new AppError(409, "Funding transaction could not be completed.");
}

export async function handleFundingIpn(request: Request, response: Response): Promise<void> {
  try {
    const payload = asRecord(request.body);
    await completeVerifiedFunding(payload);
    response.status(200).json({ success: true });
  } catch (error) {
    if (error instanceof AppError) {
      response.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }
    response.status(500).json({ success: false, message: "Payment verification failed." });
  }
}

export async function handleFundingSuccess(request: Request, response: Response): Promise<void> {
  const fallback = `${env.clientOrigin}/funding?payment=failed`;
  try {
    await completeVerifiedFunding(asRecord(request.body));
    response.redirect(303, `${env.clientOrigin}/funding?payment=success`);
  } catch {
    response.redirect(303, fallback);
  }
}

async function markFundingOutcome(
  payload: Record<string, unknown>,
  outcome: "failed" | "canceled",
): Promise<void> {
  const transactionId = payload.tran_id;
  if (typeof transactionId !== "string" || transactionId.trim().length === 0) return;
  assertDatabaseReady();
  await FundingModel.updateOne(
    { transactionId: transactionId.trim(), paymentStatus: "pending" },
    { $set: { paymentStatus: outcome } },
  );
}

export async function handleFundingFail(request: Request, response: Response): Promise<void> {
  try {
    await markFundingOutcome(asRecord(request.body), "failed");
  } catch {
    // The browser always returns to the client page; no payment is marked succeeded here.
  }
  response.redirect(303, `${env.clientOrigin}/funding?payment=failed`);
}

export async function handleFundingCancel(request: Request, response: Response): Promise<void> {
  try {
    await markFundingOutcome(asRecord(request.body), "canceled");
  } catch {
    // The browser always returns to the client page; no payment is marked succeeded here.
  }
  response.redirect(303, `${env.clientOrigin}/funding?payment=canceled`);
}
