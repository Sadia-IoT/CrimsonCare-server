import { Router } from "express";
import { listDistricts, listUpazilas } from "../controllers/locations.controller";

export const locationsRouter = Router();

locationsRouter.get("/districts", listDistricts);
locationsRouter.get("/districts/:districtId/upazilas", listUpazilas);
