import { createServerFn } from "@tanstack/react-start";

interface ReverseGeocodeInput {
  lat: number;
  lng: number;
}

interface GeocodeResult {
  address_components?: Array<{
    long_name: string;
    short_name: string;
    types: string[];
  }>;
  formatted_address: string;
  geometry?: {
    location: { lat: number; lng: number };
    location_type?: string;
  };
  types?: string[];
}

function hasStreetNumber(result: GeocodeResult): boolean {
  return !!result.address_components?.some((c) => c.types.includes("street_number"));
}

function distMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const x =
    Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * R * Math.asin(Math.sqrt(x));
}

export const reverseGeocodeFn = createServerFn({ method: "GET" })
  .inputValidator((input: unknown): ReverseGeocodeInput => {
    const v = input as Partial<ReverseGeocodeInput>;
    if (typeof v?.lat !== "number" || typeof v?.lng !== "number") {
      throw new Error("lat and lng required");
    }
    return { lat: v.lat, lng: v.lng };
  })
  .handler(async ({ data }) => {
    const key = process.env.GOOGLE_MAPS_API_KEY;
    if (!key) return { address: "" };

    const target = { lat: data.lat, lng: data.lng };

    try {
      // Strategy: ask Geocoding API for ALL results around the point, then pick the
      // closest one that has a street_number (i.e. a real house address).
      // result_type=street_address|premise biases to addressable buildings, not roads/areas.
      const geoUrl =
        `https://maps.googleapis.com/maps/api/geocode/json` +
        `?latlng=${data.lat},${data.lng}` +
        `&result_type=street_address|premise|subpremise` +
        `&key=${key}`;
      const geoRes = await fetch(geoUrl);
      if (geoRes.ok) {
        const geoJson = (await geoRes.json()) as {
          status: string;
          results: GeocodeResult[];
        };
        if (geoJson.status === "OK" && geoJson.results?.length) {
          const withNumbers = geoJson.results.filter(hasStreetNumber);
          const pool = withNumbers.length ? withNumbers : geoJson.results;
          // Pick the result whose geometry is closest to the dropped pin
          const best = pool
            .map((r) => ({
              r,
              d: r.geometry?.location ? distMeters(target, r.geometry.location) : Infinity,
            }))
            .sort((a, b) => a.d - b.d)[0];
          if (best?.r.formatted_address) {
            return { address: best.r.formatted_address };
          }
        }
      }

      // Fallback: unrestricted reverse geocode (street name only is better than nothing)
      const fbUrl = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${data.lat},${data.lng}&key=${key}`;
      const fbRes = await fetch(fbUrl);
      if (!fbRes.ok) return { address: "" };
      const fbJson = (await fbRes.json()) as {
        status: string;
        results: GeocodeResult[];
      };
      if (fbJson.status !== "OK" || !fbJson.results?.length) return { address: "" };
      const withNumbers = fbJson.results.filter(hasStreetNumber);
      const chosen = withNumbers[0] ?? fbJson.results[0];
      return { address: chosen.formatted_address ?? "" };
    } catch {
      return { address: "" };
    }
  });
