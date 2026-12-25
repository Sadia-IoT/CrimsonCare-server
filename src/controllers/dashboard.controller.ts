import type { Request, Response } from "express";
import { FundingModel } from "../models/funding.model";
import { DonationRequestModel } from "../models/donation-request.model";
import { UserModel } from "../models/user.model";
import { assertDatabaseReady } from "../utils/http";
import { REQUEST_STATUSES, type DonationStatus } from "../utils/validation";

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function getDashboardStats(request: Request, response: Response): Promise<void> {
  assertDatabaseReady();
  const role = request.authUser!.role;

  const now = new Date();
  const rangeStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));

  const [donorCount, requestCount, fundingTotals, statusRows, monthlyRows, ownRecentRequests] =
    await Promise.all([
      UserModel.countDocuments({ role: "donor" }),
      DonationRequestModel.countDocuments(),
      FundingModel.aggregate([
        { $match: { paymentStatus: "succeeded" } },
        { $group: { _id: null, totalMinor: { $sum: "$amountMinor" }, count: { $sum: 1 } } },
      ]),
      DonationRequestModel.aggregate<{ _id: DonationStatus; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      DonationRequestModel.aggregate<{ _id: string; count: number }>([
        { $match: { createdAt: { $gte: rangeStart } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            count: { $sum: 1 },
          },
        },
      ]),
      role === "donor"
        ? DonationRequestModel.find({ requesterId: request.authUser!.id })
            .select(
              "recipientName recipientDistrict recipientUpazila bloodGroup donationDate donationTime status donorName donorEmail createdAt",
            )
            .sort({ createdAt: -1 })
            .limit(3)
            .lean()
        : Promise.resolve([]),
    ]);

  const requestsByStatus: Record<DonationStatus, number> = {
    pending: 0,
    inprogress: 0,
    done: 0,
    canceled: 0,
  };
  for (const row of statusRows) {
    if (REQUEST_STATUSES.includes(row._id)) requestsByStatus[row._id] = row.count;
  }

  const countByMonth = new Map(monthlyRows.map((row) => [row._id, row.count]));
  const monthlyRequests = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + index, 1),
    );
    const month = monthKey(date);
    return {
      month,
      label: new Intl.DateTimeFormat("en-US", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(date),
      count: countByMonth.get(month) ?? 0,
    };
  });

  response.status(200).json({
    success: true,
    data: {
      totalDonors: donorCount,
      totalDonationRequests: requestCount,
      totalFundingMinor: fundingTotals[0]?.totalMinor ?? 0,
      successfulFundingCount: fundingTotals[0]?.count ?? 0,
      fundingCurrency: "BDT",
      requestsByStatus,
      monthlyRequests,
      ...(role === "donor" ? { recentRequests: ownRecentRequests } : {}),
    },
  });
}
