import type { Request, Response } from "express";
import { authenticateUser, registerDonor } from "../services/auth.service";
import { AppError } from "../utils/app-error";
import {
  asRecord,
  BLOOD_GROUPS,
  enumValue,
  requiredString,
  validEmail,
  validUrl,
} from "../utils/validation";
import { assertOnlyKeys, safeUser } from "../utils/http";
import { assertBangladeshLocation } from "../services/locations.service";

export async function register(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  assertOnlyKeys(body, [
    "name",
    "email",
    "password",
    "confirmPassword",
    "avatarUrl",
    "bloodGroup",
    "district",
    "upazila",
  ]);
  const name = requiredString(body, "name", { max: 100 });
  const email = validEmail(requiredString(body, "email", { max: 254 }));
  const password = requiredString(body, "password", { min: 8, max: 128 });
  const confirmPassword = requiredString(body, "confirmPassword", { min: 8, max: 128 });
  if (password !== confirmPassword) throw new AppError(400, "Passwords do not match.");
  const avatarUrl = validUrl(requiredString(body, "avatarUrl", { max: 2048 }), "avatarUrl");
  const bloodGroup = enumValue(body.bloodGroup, "bloodGroup", BLOOD_GROUPS);
  const district = requiredString(body, "district", { max: 100 });
  const upazila = requiredString(body, "upazila", { max: 100 });
  assertBangladeshLocation(district, upazila);

  const { user, token } = await registerDonor({
    name,
    email,
    password,
    avatarUrl,
    bloodGroup,
    district,
    upazila,
  });
  response.status(201).json({
    success: true,
    data: { user: safeUser(user.toObject()), token },
  });
}

export async function login(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  assertOnlyKeys(body, ["email", "password"]);
  const email = validEmail(requiredString(body, "email", { max: 254 }));
  const password = requiredString(body, "password", { min: 1, max: 128 });

  const { user, token } = await authenticateUser(email, password);
  response.status(200).json({
    success: true,
    data: { user: safeUser(user.toObject()), token },
  });
}

export async function getCurrentUser(request: Request, response: Response): Promise<void> {
  response.status(200).json({ success: true, data: request.authUser });
}
