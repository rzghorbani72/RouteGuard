import type { Point } from "./plan";
import { createRequestCache, RateLimitedError } from "./requestCache";
import { queryKeys } from "./queryKeys";
import { messages } from "../messages";

const text = messages.en;
export type Location = Point & { label: string };
export type LocationTarget = "origin" | "destination";

function parseLocations(value: unknown): Location[] {
  if (typeof value !== "object" || value === null || !("results" in value))
    return [];
  const results: unknown = value.results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((item: unknown) => {
    if (
      typeof item !== "object" ||
      item === null ||
      !("name" in item) ||
      !("latitude" in item) ||
      !("longitude" in item)
    )
      return [];
    if (
      typeof item.name !== "string" ||
      typeof item.latitude !== "number" ||
      !Number.isFinite(item.latitude) ||
      item.latitude < -90 ||
      item.latitude > 90 ||
      typeof item.longitude !== "number" ||
      !Number.isFinite(item.longitude) ||
      item.longitude < -180 ||
      item.longitude > 180
    )
      return [];
    const region =
      "admin1" in item && typeof item.admin1 === "string" ? item.admin1 : "";
    const country =
      "country" in item && typeof item.country === "string" ? item.country : "";
    return [
      {
        latitude: item.latitude,
        longitude: item.longitude,
        label: [item.name, region, country].filter(Boolean).join(", "),
      },
    ];
  });
}

const cachedSearch = createRequestCache<Location[]>(10 * 60_000, 100);
const cachedReverseGeocode = createRequestCache<string | null>(
  10 * 60_000,
  100,
);
let searchCooldownUntil = 0;

export function searchLocations(name: string): Promise<Location[]> {
  const count = 5,
    language = "en";
  return cachedSearch(
    queryKeys.placeSearch(name, count, language),
    async (signal) => {
      if (Date.now() < searchCooldownUntil)
        throw new Error(text.searchRateLimited);
      const params = new URLSearchParams({
        name,
        count: String(count),
        language,
        format: "json",
      });
      const response = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?${params}`,
        { signal },
      );
      if (response.status === 429) {
        const error = new RateLimitedError(
          text.searchRateLimited,
          response.headers.get("Retry-After"),
        );
        searchCooldownUntil = Date.now() + error.retryDelayMs;
        throw error;
      }
      if (!response.ok) throw new Error(text.searchError);
      return parseLocations(await response.json());
    },
  );
}

export function reverseGeocode(point: Point): Promise<string | null> {
  return cachedReverseGeocode(
    queryKeys.reverseGeocode(point),
    async (signal) => {
      const params = new URLSearchParams({
        latitude: String(point.latitude),
        longitude: String(point.longitude),
      });
      const response = await fetch(`/api/routing/reverse-geocode/?${params}`, {
        signal,
      });
      if (response.status === 429)
        throw new RateLimitedError(
          text.providerRateLimited,
          response.headers.get("Retry-After"),
        );
      if (!response.ok) throw new Error("Place lookup unavailable");
      const data: unknown = await response.json();
      if (typeof data !== "object" || data === null || !("name" in data))
        throw new Error("Invalid place lookup response");
      return typeof data.name === "string" && data.name.trim()
        ? data.name.trim()
        : null;
    },
  );
}
