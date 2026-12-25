import { Router } from "express";
import {
  confirmDonation,
  createRequest,
  deleteRequest,
  getRequest,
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

// Public board: only pending requests, and only non-contact summary fields.
donationRequestsRouter.get("/public", asyncHandler(listPublicRequests));

// Own request history is available to every signed-in account that can create requests.
donationRequestsRouter.get("/mine", requireAuth, asyncHandler(listMyRequests));

// Full request list is for admins and volunteers (volunteers have read-only management).
donationRequestsRouter.get(
  "/",
  requireAuth,
  requireAdminOrVolunteer,
  asyncHandler(listRequests),
);

// Donors, volunteers, and admins can create requests while their account is active.
donationRequestsRouter.post("/", requireAuth, asyncHandler(createRequest));

// Only donors can respond to a pending request and become its assigned donor.
donationRequestsRouter.post(
  "/:id/confirm-donation",
  requireAuth,
  requireRoles("donor"),
  asyncHandler(confirmDonation),
);

// Donors may update only their own requests; admins and volunteers may update status.
donationRequestsRouter.patch(
  "/:id/status",
  requireAuth,
  requireRoles("donor", "admin", "volunteer"),
  asyncHandler(updateRequestStatus),
);
donationRequestsRouter.get("/:id", requireAuth, asyncHandler(getRequest));
donationRequestsRouter.patch("/:id", requireAuth, asyncHandler(updateRequest));
donationRequestsRouter.delete("/:id", requireAuth, asyncHandler(deleteRequest));
