import type { Request, Response } from "express";
import { districts, getUpazilas } from "../services/locations.service";

export function listDistricts(_request: Request, response: Response): void {
  response.status(200).json({
    success: true,
    data: districts.map(({ id, name }) => ({ id, name })),
  });
}

export function listUpazilas(request: Request, response: Response): void {
  response.status(200).json({
    success: true,
    data: getUpazilas(request.params.districtId),
  });
}
