import { messages } from "../messages";

export type Point = { latitude: number; longitude: number };
export type PlanRequest = {
  origin: Point;
  destination: Point;
  departure_at: string;
  load_weight_lb: number;
  sample_interval_miles: number;
};
type Weather = { wind_mph: number | null; rain_in_per_hour: number | null; snow_in_per_hour: number | null };
export type Checkpoint = Point & { distance_miles: number; eta: string; weather: Weather; risk: string | null; missing_weather: string[] };
export type RouteGeometry = { type: "LineString"; coordinates: [number, number][] };
export type Route = { id: string; geometry: RouteGeometry; distance_miles: number; duration_seconds: number; eligible: boolean; miles_by_risk: Record<string, number>; checkpoints: Checkpoint[] };
export type TripPlan = { routes: Route[]; recommended_route_id: string | null; limitations: string[] };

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
    optionalNumber(value.weather.wind_mph) && optionalNumber(value.weather.rain_in_per_hour) && optionalNumber(value.weather.snow_in_per_hour);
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
    (typeof value.recommended_route_id === "string" || value.recommended_route_id === null) && strings(value.limitations);
}

export async function planTrip(input: PlanRequest, signal: AbortSignal): Promise<TripPlan> {
  const response = await fetch("/api/routing/plan/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  const data: unknown = await response.json();
  if (!response.ok) {
    throw new Error(object(data) && typeof data.detail === "string" ? data.detail : messages.en.unavailable);
  }
  if (!tripPlan(data)) throw new Error(messages.en.invalidResponse);
  return data;
}
