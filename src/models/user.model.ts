import { model, models, Schema, type HydratedDocument, type Model } from "mongoose";
import type { BloodGroup, UserRole, UserStatus } from "../utils/validation";

export interface User {
  name: string;
  email: string;
  emailVerified?: boolean;
  image?: string;
  passwordHash?: string;
  avatarUrl?: string;
  bloodGroup: BloodGroup;
  district: string;
  upazila: string;
  role: UserRole;
  status: UserStatus;
  legacyRefId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<User>;

const userSchema = new Schema<User>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  emailVerified: { type: Boolean, default: false },
  image: { type: String, maxlength: 2048 },
  passwordHash: { type: String, select: false },
  avatarUrl: { type: String, maxlength: 2048 },
    bloodGroup: {
      type: String,
      required: true,
      enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
    },
    district: { type: String, required: true, trim: true, maxlength: 100 },
    upazila: { type: String, required: true, trim: true, maxlength: 100 },
    role: { type: String, enum: ["admin", "donor", "volunteer"], default: "donor" },
    status: { type: String, enum: ["active", "blocked"], default: "active" },
    legacyRefId: { type: String, trim: true, unique: true, sparse: true },
  },
  { timestamps: true, versionKey: false },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ role: 1, status: 1 });
userSchema.index({ bloodGroup: 1, district: 1, upazila: 1, status: 1 });

userSchema.set("toJSON", {
  transform(_document, returned) {
    const safe = { ...returned };
    Reflect.deleteProperty(safe, "passwordHash");
    return safe;
  },
});

export const UserModel =
  (models.User as Model<User> | undefined) ?? model<User>("User", userSchema);
