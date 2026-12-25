import { model, models, Schema, type HydratedDocument, type Model, Types } from "mongoose";

export type PaymentStatus = "pending" | "succeeded" | "failed" | "canceled";
export type PaymentProvider = "sslcommerz";

export const MIN_FUNDING_MINOR = 100;
export const MAX_FUNDING_MINOR = 100_000_000;

export interface Funding {
  userId: Types.ObjectId;
  userName: string;
  transactionId: string;
  amountMinor: number;
  currency: string;
  provider: PaymentProvider;
  providerPaymentId: string | null;
  providerSessionId: string | null;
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
    transactionId: { type: String, required: true, trim: true, maxlength: 100 },
    amountMinor: {
      type: Number,
      required: true,
      min: MIN_FUNDING_MINOR,
      max: MAX_FUNDING_MINOR,
      validate: {
        validator: Number.isInteger,
        message: "amountMinor must be an integer number of minor currency units.",
      },
    },
    currency: { type: String, required: true, uppercase: true, default: "BDT", maxlength: 3 },
    provider: { type: String, enum: ["sslcommerz"], required: true, default: "sslcommerz" },
    providerPaymentId: { type: String, default: null, maxlength: 200 },
    providerSessionId: { type: String, default: null, maxlength: 200 },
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

fundingSchema.index({ transactionId: 1 }, { unique: true });
fundingSchema.index({ userId: 1, createdAt: -1 });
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
