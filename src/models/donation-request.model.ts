import { model, models, Schema, type HydratedDocument, type Model, Types } from "mongoose";
import type { BloodGroup, DonationStatus } from "../utils/validation";

export interface DonationRequest {
  requesterId: Types.ObjectId;
  requesterName: string;
  requesterEmail: string;
  recipientName: string;
  recipientDistrict: string;
  recipientUpazila: string;
  hospitalName: string;
  address: string;
  bloodGroup: BloodGroup;
  donationDate: Date;
  donationTime: string;
  message: string;
  status: DonationStatus;
  donorId: Types.ObjectId | null;
  donorName: string | null;
  donorEmail: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type DonationRequestDocument = HydratedDocument<DonationRequest>;

const donationRequestSchema = new Schema<DonationRequest>(
  {
    requesterId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    requesterName: { type: String, required: true, trim: true, maxlength: 100 },
    requesterEmail: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    recipientName: { type: String, required: true, trim: true, maxlength: 100 },
    recipientDistrict: { type: String, required: true, trim: true, maxlength: 100 },
    recipientUpazila: { type: String, required: true, trim: true, maxlength: 100 },
    hospitalName: { type: String, required: true, trim: true, maxlength: 160 },
    address: { type: String, required: true, trim: true, maxlength: 300 },
    bloodGroup: {
      type: String,
      required: true,
      enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
    },
    donationDate: { type: Date, required: true },
    donationTime: { type: String, required: true, trim: true, maxlength: 40 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    status: {
      type: String,
      enum: ["pending", "inprogress", "done", "canceled"],
      default: "pending",
      index: true,
    },
    donorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    donorName: { type: String, default: null },
    donorEmail: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

donationRequestSchema.index({ requesterId: 1, status: 1, createdAt: -1 });
donationRequestSchema.index({ status: 1, donationDate: 1 });
donationRequestSchema.index({ status: 1, bloodGroup: 1, recipientDistrict: 1 });

export const DonationRequestModel =
  (models.DonationRequest as Model<DonationRequest> | undefined) ??
  model<DonationRequest>("DonationRequest", donationRequestSchema);
