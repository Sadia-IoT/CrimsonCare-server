import type { Request, Response } from "express";
import { FundingModel } from "../models/funding.model";
import { AppError } from "../utils/app-error";
import { assertDatabaseReady, assertOnlyKeys, paginationMeta } from "../utils/http";
import { asRecord, enumValue, pagination, requiredString } from "../utils/validation";

export async function listFunding(request: Request, response: Response): Promise<void> {
  const { page, limit, skip } = pagination(request.query);
  assertDatabaseReady();
  const [fundings, total] = await Promise.all([
    FundingModel.find({ paymentStatus: "succeeded" })
      .sort({ fundingDate: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    FundingModel.countDocuments({ paymentStatus: "succeeded" }),
  ]);
  response.status(200).json({
    success: true,
    data: fundings,
    pagination: paginationMeta(total, page, limit),
  });
}

export async function createFundingRecord(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  assertOnlyKeys(body, ["amount", "currency", "provider"]);
  const amount = body.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 1 || amount > 1000000) {
    throw new AppError(400, "amount must be a number between 1 and 1000000.");
  }
  const currency = (body.currency === undefined
    ? "BDT"
    : requiredString(body, "currency", { max: 3 })
  ).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new AppError(400, "currency must be a 3-letter code.");
  const provider = enumValue(body.provider, "provider", ["stripe", "sslcommerz"] as const);

  assertDatabaseReady();
  const record = await FundingModel.create({
    userId: request.authUser!.id,
    userName: request.authUser!.name,
    amount,
    currency,
    provider,
    paymentStatus: "pending",
    providerPaymentId: null,
    fundingDate: null,
  });
  response.status(201).json({
    success: true,
    message: "Funding record created. Payment must be verified before it is counted.",
    data: record,
  });
}
