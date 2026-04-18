import { createServerFn } from "@tanstack/react-start";

interface ReverseGeocodeInput {
  lat: number;
  lng: number;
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

    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${data.lat},${data.lng}&key=${key}`;
      const res = await fetch(url);
      if (!res.ok) return { address: "" };
      const json = (await res.json()) as {
        status: string;
        results: Array<{ formatted_address: string }>;
      };
      if (json.status !== "OK" || !json.results?.length) return { address: "" };
      return { address: json.results[0].formatted_address ?? "" };
    } catch {
      return { address: "" };
    }
  });
