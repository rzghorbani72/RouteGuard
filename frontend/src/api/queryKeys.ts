import type { PlanRequest, Point } from "./plan";

export const queryKeys = {
  tripPlan: (input: PlanRequest) =>
    [
      "trip-plan",
      input.origin.latitude,
      input.origin.longitude,
      input.destination.latitude,
      input.destination.longitude,
      input.departure_at,
      input.load_weight_lb,
      input.sample_interval_miles,
    ] as const,
  placeSearch: (name: string, count: number, language: string) =>
    ["place-search", name.trim().toLowerCase(), count, language] as const,
  reverseGeocode: (point: Point) =>
    ["reverse-geocode", point.latitude, point.longitude] as const,
  radar: ["radar", "latest"] as const,
};
