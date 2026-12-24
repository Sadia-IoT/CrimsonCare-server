import { rateLimit } from "express-rate-limit";
import { Router } from "express";
import { askChatbot } from "../controllers/chatbot.controller";
import { asyncHandler } from "../utils/async-handler";

export const chatbotRouter = Router();

chatbotRouter.post(
  "/",
  rateLimit({
    windowMs: 60 * 1000,
    limit: 6,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      message: "Too many questions. Please wait a minute before trying again.",
    },
  }),
  asyncHandler(askChatbot),
);
