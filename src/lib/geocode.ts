import { reverseGeocodeFn } from "./geocode.functions";

/**
 * Reverse geocode a lat/lng to a human-readable address using Google Geocoding API.
 * Runs on the server to keep the API key private.
 */
export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "";
  try {
    const res = await reverseGeocodeFn({ data: { lat, lng } });
    return res.address ?? "";
  } catch {
    return "";
  }
}
