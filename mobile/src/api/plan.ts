import { messages } from "../messages";
import { API_BASE_URL } from "./config";
import { createRequestCache, RateLimitedError } from "./requestCache";
import { queryKeys } from "./queryKeys";

export const FORECAST_HORIZON_HOURS = 48;

export type Point = { latitude: number; longitude: number };
export type PlanRequest = {
  origin: Point;
  destination: Point;
  departure_at: string;
  load_weight_lb: number;
  sample_interval_miles: number;
};
export type Weather = {
  wind_mph: number | null;
  rain_in_per_hour: number | null;
  snow_in_per_hour: number | null;
  visibility_m: number | null;
  weather_code: number | null;
  temperature_c: number | null;
};
export type Forecast = {
  weather: Weather;
  risk: string | null;
  missing_weather: string[];
};
export type Checkpoint = Point & {
  distance_miles: number;
  eta: string;
  weather: Weather;
  risk: string | null;
  missing_weather: string[];
  forecast: Forecast[];
};
export type RouteGeometry = {
  type: "LineString";
  coordinates: [number, number][];
};
export type Route = {
  id: string;
  geometry: RouteGeometry;
  distance_miles: number;
  duration_seconds: number;
  eligible: boolean;
  miles_by_risk: Record<string, number>;
  checkpoints: Checkpoint[];
};
export type TripPlan = {
  routes: Route[];
  recommended_route_id: string | null;
  limitations: string[];
  forecast_start: string | null;
  weather_source?: "open_meteo" | "tomorrow_io" | "weatherapi";
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
function isNullableNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}
function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item: unknown) => typeof item === "string")
  );
}
function isWeather(value: unknown): value is Weather {
  return (
    isRecord(value) &&
    isNullableNumber(value.wind_mph) &&
    isNullableNumber(value.rain_in_per_hour) &&
    isNullableNumber(value.snow_in_per_hour) &&
    isNullableNumber(value.visibility_m) &&
    isNullableNumber(value.weather_code) &&
    isNullableNumber(value.temperature_c)
  );
}

function isForecast(value: unknown): value is Forecast {
  return (
    isRecord(value) &&
    isWeather(value.weather) &&
    (typeof value.risk === "string" || value.risk === null) &&
    isStringArray(value.missing_weather)
  );
}

function isCheckpoint(value: unknown): value is Checkpoint {
  if (!isRecord(value)) return false;
  return (
    isFiniteNumber(value.latitude) &&
    isFiniteNumber(value.longitude) &&
    isFiniteNumber(value.distance_miles) &&
    typeof value.eta === "string" &&
    Number.isFinite(Date.parse(value.eta)) &&
    Array.isArray(value.forecast) &&
    value.forecast.length === FORECAST_HORIZON_HOURS + 1 &&
    value.forecast.every(isForecast) &&
    isForecast(value)
  );
}
function isRouteGeometry(value: unknown): value is RouteGeometry {
  return (
    isRecord(value) &&
    value.type === "LineString" &&
    Array.isArray(value.coordinates) &&
    value.coordinates.length >= 2 &&
    value.coordinates.every(
      (point: unknown) =>
        Array.isArray(point) &&
        point.length === 2 &&
        isFiniteNumber(point[0]) &&
        isFiniteNumber(point[1]) &&
        point[0] >= -180 &&
        point[0] <= 180 &&
        point[1] >= -90 &&
        point[1] <= 90,
    )
  );
}
function isRoute(value: unknown): value is Route {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    isRouteGeometry(value.geometry) &&
    isFiniteNumber(value.distance_miles) &&
    isFiniteNumber(value.duration_seconds) &&
    typeof value.eligible === "boolean" &&
    isRecord(value.miles_by_risk) &&
    Object.values(value.miles_by_risk).every(isFiniteNumber) &&
    Array.isArray(value.checkpoints) &&
    value.checkpoints.every(isCheckpoint)
  );
}
function isTripPlan(value: unknown): value is TripPlan {
  return (
    isRecord(value) &&
    Array.isArray(value.routes) &&
    value.routes.every(isRoute) &&
    (value.weather_source === undefined ||
      value.weather_source === "open_meteo" ||
      value.weather_source === "weatherapi" ||
      value.weather_source === "tomorrow_io") &&
    (typeof value.recommended_route_id === "string" ||
      value.recommended_route_id === null) &&
    isStringArray(value.limitations) &&
    (value.forecast_start === null ||
      (typeof value.forecast_start === "string" &&
        Number.isFinite(Date.parse(value.forecast_start))))
  );
}

function extractErrorMessage(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const message = extractErrorMessage(item);
      if (message) return message;
    }
  } else if (isRecord(value)) {
    for (const item of Object.values(value)) {
      const message = extractErrorMessage(item);
      if (message) return message;
    }
  }
  return null;
}

const cachedPlan = createRequestCache<TripPlan>(60_000, 10);

export async function planTrip(
  input: PlanRequest,
  signal: AbortSignal,
): Promise<TripPlan> {
  const departure = Date.parse(input.departure_at);
  if (!Number.isFinite(departure) || departure < Date.now()) {
    throw new Error(messages.en.invalidDeparture);
  }
  return cachedPlan(
    queryKeys.tripPlan(input),
    (requestSignal) => requestTripPlan(input, requestSignal),
    signal,
  );
}

async function requestTripPlan(
  input: PlanRequest,
  signal: AbortSignal,
): Promise<TripPlan> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/routing/plan/`, {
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
    if (
      isRecord(data) &&
      (data.code === "weather_rate_limited" ||
        data.code === "routing_rate_limited")
    ) {
      const providers = {
        open_meteo: "Open-Meteo",
        tomorrow_io: "Tomorrow.io",
        weatherapi: "WeatherAPI",
        graphhopper: "GraphHopper",
      } as const;
      const provider = data.provider;
      if (
        provider === "open_meteo" ||
        provider === "tomorrow_io" ||
        provider === "weatherapi" ||
        provider === "graphhopper"
      ) {
        throw new RateLimitedError(
          messages.en.apiRateLimited(providers[provider]),
          response.headers.get("Retry-After"),
        );
      }
      throw new RateLimitedError(
        messages.en.providerRateLimited,
        response.headers.get("Retry-After"),
      );
    }
    if (response.status === 429)
      throw new RateLimitedError(
        messages.en.providerRateLimited,
        response.headers.get("Retry-After"),
      );
    throw new Error(
      extractErrorMessage(data) ??
        (response.status >= 500
          ? messages.en.backendUnavailable
          : messages.en.unavailable),
    );
  }
  if (!isTripPlan(data)) throw new Error(messages.en.invalidResponse);
  return data;
}
