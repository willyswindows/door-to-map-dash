import { createServerFn } from "@tanstack/react-start";

export const getGoogleMapsKey = createServerFn({ method: "GET" }).handler(async () => {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) {
    return { key: "", error: "GOOGLE_MAPS_API_KEY is not configured" };
  }
  return { key, error: null };
});
