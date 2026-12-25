import { UserModel } from "../models/user.model";
import { assertDatabaseReady } from "../utils/http";
import { AppError } from "../utils/app-error";
import {
  assertJwtConfiguration,
  createAccessToken,
  hashPassword,
  verifyPassword,
} from "../utils/crypto";
import type { BloodGroup } from "../utils/validation";

export interface RegisterDonorInput {
  name: string;
  email: string;
  password: string;
  avatarUrl: string;
  bloodGroup: BloodGroup;
  district: string;
  upazila: string;
}

export async function registerDonor(input: RegisterDonorInput) {
  assertJwtConfiguration();
  assertDatabaseReady();
  const passwordHash = await hashPassword(input.password);
  const user = await UserModel.create({
    name: input.name,
    email: input.email,
    passwordHash,
    avatarUrl: input.avatarUrl,
    bloodGroup: input.bloodGroup,
    district: input.district,
    upazila: input.upazila,
    role: "donor",
    status: "active",
  });
  return { user, token: createAccessToken(user.id) };
}

export async function authenticateUser(email: string, password: string) {
  assertJwtConfiguration();
  assertDatabaseReady();
  const user = await UserModel.findOne({ email }).select("+passwordHash");
  if (!user?.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
    throw new AppError(401, "Email or password is incorrect.");
  }
  if (user.status !== "active") throw new AppError(403, "This account is blocked.");
  return { user, token: createAccessToken(user.id) };
}
