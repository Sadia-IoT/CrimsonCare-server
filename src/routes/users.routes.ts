import { Router } from "express";
import {
  getProfile,
  listUsers,
  searchDonors,
  updateProfile,
  updateUserRole,
  updateUserStatus,
} from "../controllers/users.controller";
import { requireAdmin, requireAuth } from "../middlewares/auth.middleware";
import { asyncHandler } from "../utils/async-handler";

export const usersRouter = Router();

usersRouter.get("/donors/search", asyncHandler(searchDonors));
usersRouter.get("/users/me", requireAuth, asyncHandler(getProfile));
usersRouter.patch("/users/me", requireAuth, asyncHandler(updateProfile));
usersRouter.get("/users", requireAuth, requireAdmin, asyncHandler(listUsers));
usersRouter.patch("/users/:id/status", requireAuth, requireAdmin, asyncHandler(updateUserStatus));
usersRouter.patch("/users/:id/role", requireAuth, requireAdmin, asyncHandler(updateUserRole));
