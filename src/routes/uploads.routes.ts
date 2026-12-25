import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { uploadAvatar } from "../controllers/uploads.controller";
import { asyncHandler } from "../utils/async-handler";

export const uploadsRouter = Router();

uploadsRouter.post(
  "/avatar",
  rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      message: "Too many upload attempts. Please wait a minute before trying again.",
    },
  }),
  asyncHandler(uploadAvatar),
);
