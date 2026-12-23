import { Router } from "express";
import { getDashboardStats } from "../controllers/dashboard.controller";
import { requireAuth, requireRoles } from "../middlewares/auth.middleware";
import { asyncHandler } from "../utils/async-handler";

export const dashboardRouter = Router();

dashboardRouter.get(
  "/stats",
  requireAuth,
  requireRoles("admin", "volunteer", "donor"),
  asyncHandler(getDashboardStats),
);
