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

/**
 * Validates a district/upazila pair against the bundled Bangladesh dataset and
 * returns the canonical spelling used for storage and exact-match queries.
 */
export function resolveBangladeshLocation(
  districtName: string,
  upazilaName: string,
): { district: string; upazila: string } {
  const district = districts.find(
    (item) => item.name.toLocaleLowerCase() === districtName.trim().toLocaleLowerCase(),
  );
  const upazila = district
    ? locationData.upazilas.find(
        (item) =>
          item.districtId === district.id &&
          item.name.toLocaleLowerCase() === upazilaName.trim().toLocaleLowerCase(),
      )
    : undefined;

  if (!district || !upazila) {
    throw new AppError(400, "Select a valid Bangladesh district and upazila combination.");
  }

  return { district: district.name, upazila: upazila.name };
}

export function assertBangladeshLocation(districtName: string, upazilaName: string): void {
  resolveBangladeshLocation(districtName, upazilaName);
}
