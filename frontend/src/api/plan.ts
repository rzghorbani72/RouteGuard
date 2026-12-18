import { messages } from "../messages";
import { createRequestCache, RateLimitedError } from "./requestCache";
import { queryKeys } from "./queryKeys";

export type Point = { latitude: number; longitude: number };
export type PlanRequest = {
  origin: Point;
  destination: Point;
  departure_at: string;
  load_weight_lb: number;
  sample_interval_miles: number;
};
type Weather = { wind_mph: number | null; rain_in_per_hour: number | null; snow_in_per_hour: number | null; visibility_m: number | null; weather_code: number | null; temperature_c: number | null };
export type Forecast = { weather: Weather; risk: string | null; missing_weather: string[] };
export type Checkpoint = Point & { distance_miles: number; eta: string; weather: Weather; risk: string | null; missing_weather: string[]; forecast: Forecast[] };
export type RouteGeometry = { type: "LineString"; coordinates: [number, number][] };
export type Route = { id: string; geometry: RouteGeometry; distance_miles: number; duration_seconds: number; eligible: boolean; miles_by_risk: Record<string, number>; checkpoints: Checkpoint[] };
export type TripPlan = { routes: Route[]; recommended_route_id: string | null; limitations: string[]; forecast_start: string | null; weather_source?: "open_meteo" | "tomorrow_io" };

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function number(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
function optionalNumber(value: unknown): value is number | null {
  return value === null || number(value);
}
function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === "string");
}
function checkpoint(value: unknown): value is Checkpoint {
  if (!object(value) || !object(value.weather)) return false;
  return number(value.latitude) && number(value.longitude) && number(value.distance_miles) &&
    typeof value.eta === "string" && Number.isFinite(Date.parse(value.eta)) &&
    (typeof value.risk === "string" || value.risk === null) && strings(value.missing_weather) &&
    optionalNumber(value.weather.wind_mph) && optionalNumber(value.weather.rain_in_per_hour) && optionalNumber(value.weather.snow_in_per_hour) && optionalNumber(value.weather.visibility_m) && optionalNumber(value.weather.weather_code) && optionalNumber(value.weather.temperature_c) &&
    Array.isArray(value.forecast) && value.forecast.length === 49 && value.forecast.every(forecast);
}
function forecast(value: unknown): value is Forecast {
  return object(value) && object(value.weather) && optionalNumber(value.weather.wind_mph) && optionalNumber(value.weather.rain_in_per_hour) && optionalNumber(value.weather.snow_in_per_hour) && optionalNumber(value.weather.visibility_m) && optionalNumber(value.weather.weather_code) && optionalNumber(value.weather.temperature_c) &&
    (typeof value.risk === "string" || value.risk === null) && strings(value.missing_weather);
}
function geometry(value: unknown): value is RouteGeometry {
  return object(value) && value.type === "LineString" && Array.isArray(value.coordinates) &&
    value.coordinates.length >= 2 && value.coordinates.every((point: unknown) =>
      Array.isArray(point) && point.length === 2 && number(point[0]) && number(point[1]) &&
      point[0] >= -180 && point[0] <= 180 && point[1] >= -90 && point[1] <= 90);
}
function route(value: unknown): value is Route {
  return object(value) && typeof value.id === "string" && geometry(value.geometry) && number(value.distance_miles) && number(value.duration_seconds) &&
    typeof value.eligible === "boolean" && object(value.miles_by_risk) && Object.values(value.miles_by_risk).every(number) &&
    Array.isArray(value.checkpoints) && value.checkpoints.every(checkpoint);
}
function tripPlan(value: unknown): value is TripPlan {
  return object(value) && Array.isArray(value.routes) && value.routes.every(route) &&
    (value.weather_source === undefined || value.weather_source === "open_meteo" || value.weather_source === "tomorrow_io") &&
    (typeof value.recommended_route_id === "string" || value.recommended_route_id === null) && strings(value.limitations) &&
    (value.forecast_start === null || (typeof value.forecast_start === "string" && Number.isFinite(Date.parse(value.forecast_start))));
}

function errorMessage(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const message = errorMessage(item);
      if (message) return message;
    }
  } else if (object(value)) {
    for (const item of Object.values(value)) {
      const message = errorMessage(item);
      if (message) return message;
    }
  }
  return null;
}

const cachedPlan = createRequestCache<TripPlan>(60_000, 10);

export async function planTrip(input: PlanRequest, signal: AbortSignal): Promise<TripPlan> {
  const departure = Date.parse(input.departure_at);
  if (!Number.isFinite(departure) || departure < Date.now()) {
    throw new Error(messages.en.invalidDeparture);
  }
  return cachedPlan(queryKeys.tripPlan(input), (requestSignal) => requestPlan(input, requestSignal), signal);
}

async function requestPlan(input: PlanRequest, signal: AbortSignal): Promise<TripPlan> {
  let response: Response;
  try {
    response = await fetch("/api/routing/plan/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal,
    });
  } catch (error: unknown) {
    if (signal.aborted) throw error;
    throw new Error(messages.en.networkUnavailable);
  }
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // Proxies and servers may return an empty or non-JSON error response.
  }
  if (!response.ok) {
    if (object(data) && (data.code === "weather_rate_limited" || data.code === "routing_rate_limited")) {
      const providers = { open_meteo: "Open-Meteo", tomorrow_io: "Tomorrow.io", graphhopper: "GraphHopper" } as const;
      const provider = data.provider;
      if (provider === "open_meteo" || provider === "tomorrow_io" || provider === "graphhopper") {
        throw new RateLimitedError(messages.en.apiRateLimited(providers[provider]), response.headers.get("Retry-After"));
      }
      throw new RateLimitedError(messages.en.providerRateLimited, response.headers.get("Retry-After"));
    }
    if (response.status === 429) throw new RateLimitedError(messages.en.providerRateLimited, response.headers.get("Retry-After"));
    throw new Error(errorMessage(data) ?? (response.status >= 500 ? messages.en.backendUnavailable : messages.en.unavailable));
  }
  if (!tripPlan(data)) throw new Error(messages.en.invalidResponse);
  return data;
}
