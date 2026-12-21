import { Platform } from "react-native";
import { createRequestCache, RateLimitedError } from "./requestCache";
import { queryKeys } from "./queryKeys";
import type { Point } from "./plan";

const localHost = Platform.OS === "android" ? "10.0.2.2" : "localhost";
export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL?.trim() || `http://${localHost}:8000`).replace(/\/+$/, "");

export type Place = Point & { label: string };
const cachedSearch = createRequestCache<Place[]>(10 * 60_000, 100);
let searchCooldownUntil = 0;
const rateLimitMessage = "Place search has reached its request limit. Try again later or enter coordinates.";

export function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const count = 6;
  const language = "en";
  return cachedSearch(queryKeys.placeSearch(query, count, language), async (requestSignal) => {
    if (Date.now() < searchCooldownUntil) throw new Error(rateLimitMessage);
    const params = new URLSearchParams({ name: query, count: String(count), language, format: "json" });
    const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { signal: requestSignal });
    if (response.status === 429) {
      const error = new RateLimitedError(rateLimitMessage, response.headers.get("Retry-After"));
      searchCooldownUntil = Date.now() + error.retryDelayMs;
      throw error;
    }
    if (!response.ok) throw new Error("Place search is unavailable. Try again shortly.");
    return parsePlaces(await response.json());
  }, signal);
}

function parsePlaces(data: unknown): Place[] {
  if (typeof data !== "object" || data === null || !("results" in data) || !Array.isArray(data.results)) return [];
  return data.results.flatMap((item: unknown) => {
    if (
      typeof item !== "object" || item === null ||
      !("name" in item) || typeof item.name !== "string" ||
      !("latitude" in item) || typeof item.latitude !== "number" ||
      !Number.isFinite(item.latitude) || Math.abs(item.latitude) > 90 ||
      !("longitude" in item) || typeof item.longitude !== "number" ||
      !Number.isFinite(item.longitude) || Math.abs(item.longitude) > 180
    ) return [];

    const region = "admin1" in item && typeof item.admin1 === "string" ? item.admin1 : "";
    const country = "country" in item && typeof item.country === "string" ? item.country : "";
    return [{
      label: [item.name, region, country].filter(Boolean).join(", "),
      latitude: item.latitude,
      longitude: item.longitude,
    }];
  });
}
