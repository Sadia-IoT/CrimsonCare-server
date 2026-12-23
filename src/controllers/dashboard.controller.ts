import type { Request, Response } from "express";
import { FundingModel } from "../models/funding.model";
import { DonationRequestModel } from "../models/donation-request.model";
import { UserModel } from "../models/user.model";
import { assertDatabaseReady } from "../utils/http";

export async function getDashboardStats(request: Request, response: Response): Promise<void> {
  assertDatabaseReady();
  const [donorCount, requestCount, fundingTotals, ownRecentRequests] = await Promise.all([
    UserModel.countDocuments({ role: "donor" }),
    DonationRequestModel.countDocuments(),
    FundingModel.aggregate([
      { $match: { paymentStatus: "succeeded" } },
      { $group: { _id: null, totalAmount: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    request.authUser!.role === "donor"
      ? DonationRequestModel.find({ requesterId: request.authUser!.id })
          .sort({ createdAt: -1 })
          .limit(3)
          .lean()
      : Promise.resolve([]),
  ]);

  response.status(200).json({
    success: true,
    data: {
      totalDonors: donorCount,
      totalDonationRequests: requestCount,
      totalFunding: fundingTotals[0]?.totalAmount ?? 0,
      successfulFundingCount: fundingTotals[0]?.count ?? 0,
      ...(request.authUser!.role === "donor" ? { recentRequests: ownRecentRequests } : {}),
    },
  });
}
