import { reverseGeocodeFn } from "./geocode.functions";

/**
 * Reverse geocode a lat/lng to a street address. Uses Google's geocoder in the browser first (the Maps key
 * is restricted to our website, so server-side calls are refused), then falls back to the server.
 */
export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "";
  const fromBrowser = await browserGeocode(lat, lng);
  if (fromBrowser) return fromBrowser;
  try {
    const res = await reverseGeocodeFn({ data: { lat, lng } });
    return res.address ?? "";
  } catch {
    return "";
  }
}

async function browserGeocode(lat: number, lng: number): Promise<string> {
  const g = typeof window !== "undefined" ? (window as unknown as { google?: typeof google }).google : undefined;
  if (!g?.maps?.Geocoder) return "";
  try {
    const { results } = await new g.maps.Geocoder().geocode({ location: { lat, lng } });
    // Prefer a real house address (has a street number), closest to the tap.
    const withNumber = results.filter((r) => r.address_components.some((c) => c.types.includes("street_number")));
    const pick = (withNumber.length ? withNumber : results)
      .map((r) => {
        const p = r.geometry.location;
        const d = (p.lat() - lat) ** 2 + ((p.lng() - lng) * Math.cos((lat * Math.PI) / 180)) ** 2;
        return { r, d };
      })
      .sort((a, b) => a.d - b.d)[0]?.r;
    return pick?.formatted_address ?? "";
  } catch {
    return "";
  }
}
