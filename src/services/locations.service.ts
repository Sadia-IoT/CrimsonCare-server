import locationData from "../data/bangladesh-locations.json";
import { AppError } from "../utils/app-error";

export const districts = locationData.districts;

export function getUpazilas(districtId: unknown) {
  if (
    typeof districtId !== "string" ||
    !districts.some((district) => district.id === districtId)
  ) {
    throw new AppError(400, "A valid district is required.");
  }

  return locationData.upazilas
    .filter((upazila) => upazila.districtId === districtId)
    .map(({ name }) => name);
}

export function assertBangladeshLocation(districtName: string, upazilaName: string): void {
  const district = districts.find(
    (item) => item.name.toLocaleLowerCase() === districtName.trim().toLocaleLowerCase(),
  );
  const upazilaMatches = district
    ? locationData.upazilas.some(
        (item) =>
          item.districtId === district.id &&
          item.name.toLocaleLowerCase() === upazilaName.trim().toLocaleLowerCase(),
      )
    : false;

  if (!upazilaMatches) {
    throw new AppError(400, "Select a valid Bangladesh district and upazila combination.");
  }
}
