import { Router } from "express";
import { createFundingRecord, listFunding } from "../controllers/funding.controller";
import { requireAuth } from "../middlewares/auth.middleware";
import { asyncHandler } from "../utils/async-handler";

export const fundingRouter = Router();

fundingRouter.get("/", requireAuth, asyncHandler(listFunding));
fundingRouter.post("/", requireAuth, asyncHandler(createFundingRecord));
