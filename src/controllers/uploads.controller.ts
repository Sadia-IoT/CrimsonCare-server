import type { Request, Response } from "express";
import { uploadAvatarToImageBB } from "../services/imagebb.service";
import { assertOnlyKeys } from "../utils/http";
import { asRecord } from "../utils/validation";

export async function uploadAvatar(request: Request, response: Response): Promise<void> {
  const body = asRecord(request.body);
  assertOnlyKeys(body, ["image"]);
  const url = await uploadAvatarToImageBB(body.image);
  response.status(201).json({ success: true, data: { url } });
}
