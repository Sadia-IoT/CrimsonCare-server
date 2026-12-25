import { DonationRequestModel } from "../models/donation-request.model";
import { AppError } from "../utils/app-error";
import { assertDatabaseReady } from "../utils/http";
import type { Types } from "mongoose";

export async function acceptDonationRequest(
  requestId: Types.ObjectId,
  donor: { _id: Types.ObjectId; name: string; email: string },
) {
  assertDatabaseReady();
  const updated = await DonationRequestModel.findOneAndUpdate(
    { _id: requestId, status: "pending" },
    {
      status: "inprogress",
      donorId: donor._id,
      donorName: donor.name,
      donorEmail: donor.email,
    },
    { returnDocument: "after", runValidators: true },
  );
  if (updated) return updated;

  const exists = await DonationRequestModel.exists({ _id: requestId });
  if (!exists) throw new AppError(404, "Donation request was not found.");
  throw new AppError(409, "This request is no longer available for donation.");
}
