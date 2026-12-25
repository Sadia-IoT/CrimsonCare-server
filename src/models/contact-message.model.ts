import { model, models, Schema, type HydratedDocument, type Model } from "mongoose";

export interface ContactMessage {
  name: string;
  email: string;
  subject: string;
  message: string;
  createdAt: Date;
}

export type ContactMessageDocument = HydratedDocument<ContactMessage>;

const contactMessageSchema = new Schema<ContactMessage>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    subject: { type: String, required: true, trim: true, maxlength: 120 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

contactMessageSchema.index({ createdAt: -1 });

export const ContactMessageModel =
  (models.ContactMessage as Model<ContactMessage> | undefined) ??
  model<ContactMessage>("ContactMessage", contactMessageSchema);
