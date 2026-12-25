import type { Request, Response } from "express";
import { ContactMessageModel } from "../models/contact-message.model";
import {
  assertDatabaseReady,
  assertOnlyKeys,
  paginationMeta,
} from "../utils/http";
import {
  asRecord,
  pagination,
  requiredString,
  validEmail,
} from "../utils/validation";

export async function submitContactMessage(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  assertOnlyKeys(body, ["name", "email", "subject", "message"]);
  const name = requiredString(body, "name", { max: 100 });
  const email = validEmail(requiredString(body, "email", { max: 254 }));
  const subject = requiredString(body, "subject", { max: 120 });
  const message = requiredString(body, "message", { min: 10, max: 2000 });

  assertDatabaseReady();
  const saved = await ContactMessageModel.create({ name, email, subject, message });
  response.status(201).json({
    success: true,
    message: "Thanks — your message has been received by the CrimsonCare team.",
    data: { _id: saved._id, createdAt: saved.createdAt },
  });
}

export async function listContactMessages(request: Request, response: Response): Promise<void> {
  const { page, limit, skip } = pagination(request.query);
  assertDatabaseReady();
  const [messages, total] = await Promise.all([
    ContactMessageModel.find({})
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    ContactMessageModel.countDocuments({}),
  ]);
  response.status(200).json({
    success: true,
    data: messages,
    pagination: paginationMeta(total, page, limit),
  });
}
