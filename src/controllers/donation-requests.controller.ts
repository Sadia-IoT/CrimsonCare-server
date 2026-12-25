import type { Request, Response } from "express";
import { DonationRequestModel } from "../models/donation-request.model";
import { UserModel } from "../models/user.model";
import { acceptDonationRequest } from "../services/donation-requests.service";
import { AppError } from "../utils/app-error";
import {
  assertDatabaseReady,
  assertOnlyKeys,
  paginationMeta,
  parseObjectId,
} from "../utils/http";
import {
  asRecord,
  BLOOD_GROUPS,
  enumValue,
  pagination,
  requiredString,
  REQUEST_STATUSES,
  type DonationStatus,
  validDate,
} from "../utils/validation";
import { assertBangladeshLocation } from "../services/locations.service";

const requestFields = [
  "recipientName",
  "recipientDistrict",
  "recipientUpazila",
  "hospitalName",
  "address",
  "bloodGroup",
  "donationDate",
  "donationTime",
  "message",
] as const;

type CoordinationDetails = {
  requesterName: string | null;
  requesterEmail: string | null;
  donorName: string | null;
  donorEmail: string | null;
};

export function coordinationDetailsForViewer(
  details: CoordinationDetails,
  request: { requesterId: string; donorId: string | null },
  viewer: { id: string; role: string },
): CoordinationDetails {
  const canCoordinate =
    viewer.role === "admin" ||
    request.requesterId === viewer.id ||
    request.donorId === viewer.id;
  return canCoordinate
    ? details
    : { requesterName: null, requesterEmail: null, donorName: null, donorEmail: null };
}

function parseRequestFields(body: Record<string, unknown>) {
  const fields = {
    recipientName: requiredString(body, "recipientName", { max: 100 }),
    recipientDistrict: requiredString(body, "recipientDistrict", { max: 100 }),
    recipientUpazila: requiredString(body, "recipientUpazila", { max: 100 }),
    hospitalName: requiredString(body, "hospitalName", { max: 160 }),
    address: requiredString(body, "address", { max: 300 }),
    bloodGroup: enumValue(body.bloodGroup, "bloodGroup", BLOOD_GROUPS),
    donationDate: validDate(body.donationDate, "donationDate"),
    donationTime: requiredString(body, "donationTime", { max: 40 }),
    message: requiredString(body, "message", { max: 2000 }),
  };
  assertBangladeshLocation(fields.recipientDistrict, fields.recipientUpazila);
  return fields;
}

function parseRequestField(key: string, value: unknown): unknown {
  const body = { [key]: value };
  switch (key) {
    case "recipientName":
      return requiredString(body, key, { max: 100 });
    case "recipientDistrict":
    case "recipientUpazila":
      return requiredString(body, key, { max: 100 });
    case "hospitalName":
      return requiredString(body, key, { max: 160 });
    case "address":
      return requiredString(body, key, { max: 300 });
    case "bloodGroup":
      return enumValue(value, key, BLOOD_GROUPS);
    case "donationDate":
      return validDate(value, key);
    case "donationTime":
      return requiredString(body, key, { max: 40 });
    case "message":
      return requiredString(body, key, { max: 2000 });
    default:
      throw new AppError(400, `Unsupported request field: ${key}.`);
  }
}

export async function listPublicRequests(request: Request, response: Response): Promise<void> {
  const { page, limit, skip } = pagination(request.query);
  assertDatabaseReady();
  const filter = { status: "pending" as const };
  const [requests, total] = await Promise.all([
    DonationRequestModel.find(filter)
      .select("recipientName recipientDistrict recipientUpazila bloodGroup donationDate donationTime status")
      .sort({ donationDate: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    DonationRequestModel.countDocuments(filter),
  ]);
  response.status(200).json({
    success: true,
    data: requests,
    pagination: paginationMeta(total, page, limit),
  });
}

export async function getPublicRequest(request: Request, response: Response): Promise<void> {
  const id = parseObjectId(request.params.id, "request id");
  assertDatabaseReady();
  const donationRequest = await DonationRequestModel.findOne({
    _id: id,
    status: "pending",
  })
    .select(
      "recipientName recipientDistrict recipientUpazila hospitalName bloodGroup donationDate donationTime status",
    )
    .lean();
  if (!donationRequest) {
    throw new AppError(404, "Pending donation request was not found.");
  }
  response.status(200).json({ success: true, data: donationRequest });
}

export async function listRequests(request: Request, response: Response): Promise<void> {
  const { page, limit, skip } = pagination(request.query);
  const filter: { status?: DonationStatus } = {};
  if (request.query.status !== undefined) {
    filter.status = enumValue(request.query.status, "status", REQUEST_STATUSES);
  }
  assertDatabaseReady();
  const [requests, total] = await Promise.all([
    DonationRequestModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    DonationRequestModel.countDocuments(filter),
  ]);
  response.status(200).json({
    success: true,
    data: requests,
    pagination: paginationMeta(total, page, limit),
  });
}

export async function listMyRequests(request: Request, response: Response): Promise<void> {
  const { page, limit, skip } = pagination(request.query);
  const filter: { requesterId: string; status?: DonationStatus } = {
    requesterId: request.authUser!.id,
  };
  if (request.query.status !== undefined) {
    filter.status = enumValue(request.query.status, "status", REQUEST_STATUSES);
  }
  assertDatabaseReady();
  const [requests, total] = await Promise.all([
    DonationRequestModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    DonationRequestModel.countDocuments(filter),
  ]);
  response.status(200).json({
    success: true,
    data: requests,
    pagination: paginationMeta(total, page, limit),
  });
}

export async function getRequest(request: Request, response: Response): Promise<void> {
  const id = parseObjectId(request.params.id, "request id");
  assertDatabaseReady();
  const donationRequest = await DonationRequestModel.findById(id).lean();
  if (!donationRequest) throw new AppError(404, "Donation request was not found.");
  const { requesterId, donorId, ...requestDetails } = donationRequest;
  const coordinationDetails = coordinationDetailsForViewer(
    {
      requesterName: donationRequest.requesterName,
      requesterEmail: donationRequest.requesterEmail,
      donorName: donationRequest.donorName,
      donorEmail: donationRequest.donorEmail,
    },
    {
      requesterId: requesterId.toString(),
      donorId: donorId?.toString() ?? null,
    },
    request.authUser!,
  );
  response.status(200).json({
    success: true,
    data: { ...requestDetails, ...coordinationDetails },
  });
}

export async function createRequest(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  assertOnlyKeys(body, [...requestFields]);
  const fields = parseRequestFields(body);
  assertDatabaseReady();

  const newRequest = await DonationRequestModel.create({
    ...fields,
    requesterId: request.authUser!.id,
    requesterName: request.authUser!.name,
    requesterEmail: request.authUser!.email,
    status: "pending",
    donorId: null,
    donorName: null,
    donorEmail: null,
  });
  response.status(201).json({ success: true, data: newRequest });
}

export async function updateRequest(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  assertOnlyKeys(body, [...requestFields]);
  if (Object.keys(body).length === 0) throw new AppError(400, "At least one request field is required.");
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    fields[key] = parseRequestField(key, value);
  }

  const id = parseObjectId(request.params.id, "request id");
  assertDatabaseReady();
  const existing = await DonationRequestModel.findById(id);
  if (!existing) throw new AppError(404, "Donation request was not found.");
  assertBangladeshLocation(
    typeof fields.recipientDistrict === "string"
      ? fields.recipientDistrict
      : existing.recipientDistrict,
    typeof fields.recipientUpazila === "string"
      ? fields.recipientUpazila
      : existing.recipientUpazila,
  );
  const isOwner = existing.requesterId.toString() === request.authUser!.id;
  if (!isOwner && request.authUser!.role !== "admin") {
    throw new AppError(403, "You can only edit your own donation requests.");
  }
  if (existing.status !== "pending") {
    throw new AppError(409, "Only pending donation requests can be edited.");
  }

  Object.assign(existing, fields);
  await existing.save();
  response.status(200).json({ success: true, data: existing });
}

export async function deleteRequest(request: Request, response: Response): Promise<void> {
  const id = parseObjectId(request.params.id, "request id");
  assertDatabaseReady();
  const existing = await DonationRequestModel.findById(id);
  if (!existing) throw new AppError(404, "Donation request was not found.");
  const isOwner = existing.requesterId.toString() === request.authUser!.id;
  if (!isOwner && request.authUser!.role !== "admin") {
    throw new AppError(403, "You can only delete your own donation requests.");
  }
  if (existing.status === "inprogress") {
    throw new AppError(409, "An in-progress donation request cannot be deleted.");
  }
  await existing.deleteOne();
  response.status(200).json({ success: true, message: "Donation request deleted." });
}

export async function confirmDonation(request: Request, response: Response): Promise<void> {
  const id = parseObjectId(request.params.id, "request id");
  assertDatabaseReady();
  const donor = await UserModel.findById(request.authUser!.id).select("name email").lean();
  if (!donor) throw new AppError(401, "The account for this token no longer exists.");
  const updated = await acceptDonationRequest(id, donor);
  response.status(200).json({ success: true, data: updated });
}

export async function updateRequestStatus(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  assertOnlyKeys(body, ["status"]);
  const status = enumValue(body.status, "status", REQUEST_STATUSES);
  const id = parseObjectId(request.params.id, "request id");
  assertDatabaseReady();

  const existing = await DonationRequestModel.findById(id);
  if (!existing) throw new AppError(404, "Donation request was not found.");

  const role = request.authUser!.role;
  const isOwner = existing.requesterId.toString() === request.authUser!.id;
  const isAssignedDonor = existing.donorId?.toString() === request.authUser!.id;
  if (role === "donor" && !isOwner && !isAssignedDonor) {
    throw new AppError(403, "You cannot update this donation request.");
  }

  const isLifecycleCompletion =
    existing.status === "inprogress" && (status === "done" || status === "canceled");
  const isAdmin = role === "admin";
  if (!isLifecycleCompletion && !isAdmin) {
    throw new AppError(409, "Only an in-progress request can be marked done or canceled.");
  }
  if (existing.status === "done" || existing.status === "canceled") {
    throw new AppError(409, "Completed or canceled requests cannot be changed.");
  }

  const updated = await DonationRequestModel.findOneAndUpdate(
    { _id: id, status: existing.status },
    { status },
    { new: true, runValidators: true },
  );
  if (!updated) throw new AppError(409, "The donation request changed; reload and try again.");
  response.status(200).json({ success: true, data: updated });
}
