import { getGoogleMapsKey } from "./maps-key.functions";

let cached: Promise<string> | null = null;

export function loadGoogleMapsKey(): Promise<string> {
  if (!cached) {
    cached = getGoogleMapsKey().then((res) => {
      if (!res.key) throw new Error(res.error ?? "Missing Google Maps API key");
      return res.key;
    });
  }
  return cached;
}
