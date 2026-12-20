export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? "http://10.0.2.2:8000").replace(/\/$/, "");

export type Place = { label: string; latitude: number; longitude: number };

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({ name: query, count: "6", language: "en", format: "json" });
  const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { signal });
  if (!response.ok) throw new Error("Place search is unavailable. Try again shortly.");
  const data: unknown = await response.json();
  if (typeof data !== "object" || data === null || !("results" in data) || !Array.isArray(data.results)) return [];
  return data.results.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null || !("name" in item) || typeof item.name !== "string" || !("latitude" in item) || typeof item.latitude !== "number" || !("longitude" in item) || typeof item.longitude !== "number") return [];
    const region = "admin1" in item && typeof item.admin1 === "string" ? item.admin1 : "";
    const country = "country" in item && typeof item.country === "string" ? item.country : "";
    return [{ label: [item.name, region, country].filter(Boolean).join(", "), latitude: item.latitude, longitude: item.longitude }];
  });
}
