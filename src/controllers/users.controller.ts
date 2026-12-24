import type { Request, Response } from "express";
import { UserModel } from "../models/user.model";
import { AppError } from "../utils/app-error";
import {
  assertDatabaseReady,
  assertOnlyKeys,
  paginationMeta,
  parseObjectId,
  safeUser,
} from "../utils/http";
import {
  asRecord,
  BLOOD_GROUPS,
  enumValue,
  pagination,
  requiredString,
  USER_ROLES,
  USER_STATUSES,
  type BloodGroup,
  type UserRole,
  type UserStatus,
  validUrl,
} from "../utils/validation";
import { assertBangladeshLocation } from "../services/locations.service";

export async function getProfile(request: Request, response: Response): Promise<void> {
  assertDatabaseReady();
  const user = await UserModel.findById(request.authUser!.id).lean();
  if (!user) throw new AppError(404, "User profile was not found.");
  response.status(200).json({ success: true, data: safeUser(user) });
}

export async function updateProfile(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  assertOnlyKeys(body, ["name", "avatarUrl", "bloodGroup", "district", "upazila"]);
  if (Object.keys(body).length === 0) throw new AppError(400, "At least one profile field is required.");

  const updates: Record<string, unknown> = {};
  if (body.name !== undefined) updates.name = requiredString(body, "name", { max: 100 });
  if (body.avatarUrl !== undefined) {
    updates.avatarUrl = validUrl(requiredString(body, "avatarUrl", { max: 2048 }), "avatarUrl");
  }
  if (body.bloodGroup !== undefined) {
    updates.bloodGroup = enumValue(body.bloodGroup, "bloodGroup", BLOOD_GROUPS);
  }
  if (body.district !== undefined) updates.district = requiredString(body, "district", { max: 100 });
  if (body.upazila !== undefined) updates.upazila = requiredString(body, "upazila", { max: 100 });

  assertDatabaseReady();
  if (updates.district !== undefined || updates.upazila !== undefined) {
    const current = await UserModel.findById(request.authUser!.id)
      .select("district upazila")
      .lean();
    if (!current) throw new AppError(404, "User profile was not found.");
    assertBangladeshLocation(
      typeof updates.district === "string" ? updates.district : current.district,
      typeof updates.upazila === "string" ? updates.upazila : current.upazila,
    );
  }
  const user = await UserModel.findByIdAndUpdate(request.authUser!.id, updates, {
    new: true,
    runValidators: true,
  }).lean();
  if (!user) throw new AppError(404, "User profile was not found.");
  response.status(200).json({ success: true, data: safeUser(user) });
}

export async function listUsers(request: Request, response: Response): Promise<void> {
  const { page, limit, skip } = pagination(request.query);
  const filter: Record<string, unknown> = {};
  if (request.query.status !== undefined) {
    filter.status = enumValue(request.query.status, "status", USER_STATUSES);
  }
  if (request.query.role !== undefined) {
    filter.role = enumValue(request.query.role, "role", USER_ROLES);
  }

  assertDatabaseReady();
  const [users, total] = await Promise.all([
    UserModel.find(filter)
      .select("-passwordHash")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    UserModel.countDocuments(filter),
  ]);
  response.status(200).json({
    success: true,
    data: users.map((user) => safeUser(user)),
    pagination: paginationMeta(total, page, limit),
  });
}

export async function updateUserStatus(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  assertOnlyKeys(body, ["status"]);
  const status = enumValue(body.status, "status", USER_STATUSES);
  if (request.params.id === request.authUser!.id && status === "blocked") {
    throw new AppError(400, "You cannot block your own account.");
  }

  assertDatabaseReady();
  const user = await UserModel.findByIdAndUpdate(
    parseObjectId(request.params.id, "user id"),
    { status },
    { new: true, runValidators: true },
  ).lean();
  if (!user) throw new AppError(404, "User was not found.");
  response.status(200).json({ success: true, data: safeUser(user) });
}

export async function updateUserRole(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  assertOnlyKeys(body, ["role"]);
  const role = enumValue(body.role, "role", USER_ROLES);
  const targetId = parseObjectId(request.params.id, "user id");
  if (targetId.toString() === request.authUser!.id && role !== "admin") {
    throw new AppError(400, "You cannot remove your own administrator role.");
  }

  assertDatabaseReady();
  if (role !== "admin") {
    const adminCount = await UserModel.countDocuments({ role: "admin", status: "active" });
    const target = await UserModel.findById(targetId).select("role").lean();
    if (!target) throw new AppError(404, "User was not found.");
    if (target.role === "admin" && adminCount <= 1) {
      throw new AppError(409, "The last active administrator cannot be demoted.");
    }
  }

  const user = await UserModel.findByIdAndUpdate(
    targetId,
    { role },
    { new: true, runValidators: true },
  ).lean();
  if (!user) throw new AppError(404, "User was not found.");
  response.status(200).json({ success: true, data: safeUser(user) });
}

export async function searchDonors(request: Request, response: Response): Promise<void> {
  const bloodGroup = enumValue(request.query.bloodGroup, "bloodGroup", BLOOD_GROUPS);
  const district = requiredString({ district: request.query.district }, "district", { max: 100 });
  const upazila = requiredString({ upazila: request.query.upazila }, "upazila", { max: 100 });
  assertBangladeshLocation(district, upazila);
  const { page, limit, skip } = pagination(request.query);

  assertDatabaseReady();
  const filter: {
    bloodGroup: BloodGroup;
    district: string;
    upazila: string;
    role: UserRole;
    status: UserStatus;
  } = { bloodGroup, district, upazila, role: "donor", status: "active" };
  const [users, total] = await Promise.all([
    UserModel.find(filter)
      .select("name avatarUrl bloodGroup district upazila")
      .sort({ name: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    UserModel.countDocuments(filter),
  ]);
  response.status(200).json({
    success: true,
    data: users,
    pagination: paginationMeta(total, page, limit),
  });
}
