import { Router } from "express";
import {
  confirmDonation,
  createRequest,
  deleteRequest,
  getRequest,
  getPublicRequest,
  listMyRequests,
  listPublicRequests,
  listRequests,
  updateRequest,
  updateRequestStatus,
} from "../controllers/donation-requests.controller";
import {
  requireAdminOrVolunteer,
  requireAuth,
  requireRoles,
} from "../middlewares/auth.middleware";
import { asyncHandler } from "../utils/async-handler";

export const donationRequestsRouter = Router();

donationRequestsRouter.get("/public", asyncHandler(listPublicRequests));
donationRequestsRouter.get("/public/:id", asyncHandler(getPublicRequest));
donationRequestsRouter.get("/mine", requireAuth, requireRoles("donor", "admin"), asyncHandler(listMyRequests));
donationRequestsRouter.get("/", requireAuth, requireAdminOrVolunteer, asyncHandler(listRequests));
donationRequestsRouter.post("/", requireAuth, asyncHandler(createRequest));
donationRequestsRouter.post("/:id/confirm-donation", requireAuth, requireRoles("donor"), asyncHandler(confirmDonation));
donationRequestsRouter.patch("/:id/status", requireAuth, requireRoles("donor", "admin", "volunteer"), asyncHandler(updateRequestStatus));
donationRequestsRouter.get("/:id", requireAuth, asyncHandler(getRequest));
donationRequestsRouter.patch("/:id", requireAuth, asyncHandler(updateRequest));
donationRequestsRouter.delete("/:id", requireAuth, asyncHandler(deleteRequest));
