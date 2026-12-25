import express, { Router } from "express";
import {
  createFundingCheckout,
  handleFundingCancel,
  handleFundingFail,
  handleFundingIpn,
  handleFundingSuccess,
  listFunding,
} from "../controllers/funding.controller";
import { requireAuth } from "../middlewares/auth.middleware";
import { asyncHandler } from "../utils/async-handler";

export const fundingRouter = Router();
const callbackParser = express.urlencoded({ extended: false, limit: "64kb" });

fundingRouter.get("/", requireAuth, asyncHandler(listFunding));
fundingRouter.post("/", requireAuth, asyncHandler(createFundingCheckout));
fundingRouter.post("/ipn", callbackParser, asyncHandler(handleFundingIpn));
fundingRouter.post("/success", callbackParser, asyncHandler(handleFundingSuccess));
fundingRouter.post("/fail", callbackParser, asyncHandler(handleFundingFail));
fundingRouter.post("/cancel", callbackParser, asyncHandler(handleFundingCancel));
