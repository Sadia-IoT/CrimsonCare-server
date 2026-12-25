import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  listContactMessages,
  submitContactMessage,
} from "../controllers/contact.controller";
import { requireAdmin, requireAuth } from "../middlewares/auth.middleware";
import { asyncHandler } from "../utils/async-handler";

export const contactRouter = Router();

contactRouter.post(
  "/",
  rateLimit({
    windowMs: 60 * 1000,
    limit: 5,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      message: "Too many messages. Please wait a minute before trying again.",
    },
  }),
  asyncHandler(submitContactMessage),
);
contactRouter.get(
  "/",
  requireAuth,
  requireAdmin,
  asyncHandler(listContactMessages),
);
