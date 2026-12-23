import { model, models, Schema, type HydratedDocument, type Model, Types } from "mongoose";

export type PaymentStatus = "pending" | "succeeded" | "failed" | "canceled";
export type PaymentProvider = "stripe" | "sslcommerz";

export interface Funding {
  userId: Types.ObjectId;
  userName: string;
  amount: number;
  currency: string;
  provider: PaymentProvider;
  providerPaymentId: string | null;
  paymentStatus: PaymentStatus;
  fundingDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type FundingDocument = HydratedDocument<Funding>;

const fundingSchema = new Schema<Funding>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    userName: { type: String, required: true, trim: true, maxlength: 100 },
    amount: { type: Number, required: true, min: 1, max: 1000000 },
    currency: { type: String, required: true, uppercase: true, default: "BDT", maxlength: 3 },
    provider: { type: String, enum: ["stripe", "sslcommerz"], required: true },
    providerPaymentId: { type: String, default: null, maxlength: 200 },
    paymentStatus: {
      type: String,
      enum: ["pending", "succeeded", "failed", "canceled"],
      default: "pending",
      index: true,
    },
    fundingDate: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

fundingSchema.index({ userId:  1, createdAt: -1 });
fundingSchema.index({ paymentStatus: 1, fundingDate: -1 });
fundingSchema.index(
  { provider: 1, providerPaymentId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerPaymentId: { $type: "string" } },
  },
);

export const FundingModel =
  (models.Funding as Model<Funding> | undefined) ?? model<Funding>("Funding", fundingSchema);
