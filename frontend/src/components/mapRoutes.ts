import * as maplibregl from "maplibre-gl";
import type { Checkpoint, TripPlan } from "../api/plan";
import { messages } from "../messages";

const text = messages.en;
const levels = ["low", "moderate", "high", "severe", "no_travel"];
const colors: maplibregl.ExpressionSpecification = ["match", ["get", "risk"], "low", "#16835d", "moderate", "#b07800", "high", "#d85c00", "severe", "#cf3030", "no_travel", "#641c35", "#66757c"];

function pointRisk(point: Checkpoint, hour: number | null): string {
  const value = hour === null ? point : point.forecast[hour];
  return !value || value.missing_weather.length || !levels.includes(value.risk ?? "") ? "unknown" : value.risk!;
}
function visiblePointRisk(point: Checkpoint, hour: number | null): string {
  const value = hour === null ? point : point.forecast[hour];
  if (!value || !levels.includes(value.risk ?? "")) return "unknown";
  if (value.missing_weather.length && value.risk === "low") return "unknown";
  return value.risk!;
}
function weatherIcon(point: Checkpoint, hour: number | null): string {
  const data = hour === null ? point : point.forecast[hour];
  if (!data) return "unknown";
  if (data.weather.visibility_m !== null && data.weather.visibility_m <= 402.336) return "visibility";
  if (data.weather.weather_code === 45 || data.weather.weather_code === 48) return "fog";
  if (data.missing_weather.length) return "unknown";
  if ((data.weather.snow_in_per_hour ?? 0) > 0) return "snow";
  if ((data.weather.rain_in_per_hour ?? 0) > 0) return "rain";
  if ((data.weather.wind_mph ?? 0) >= 25) return "wind";
  return "none";
}
function ensureWeatherIcons(map: maplibregl.Map): void {
  for (const [name, symbol] of Object.entries({ visibility: "!", fog: "≡", rain: "●", snow: "✳", wind: "≋", none: "−", unknown: "?" })) {
    const id = `weather-icon-${name}`;
    if (map.hasImage(id)) continue;
    const canvas = document.createElement("canvas");
    canvas.width = 32; canvas.height = 32;
    const context = canvas.getContext("2d");
    if (!context) continue;
    context.fillStyle = "#fff";
    context.font = "bold 24px sans-serif";
    context.textAlign = "center"; context.textBaseline = "middle";
    if (name === "rain") {
      context.beginPath(); context.moveTo(16, 5); context.bezierCurveTo(13, 10, 9, 15, 9, 19); context.arc(16, 19, 7, Math.PI, 0, true); context.bezierCurveTo(23, 15, 19, 10, 16, 5); context.fill();
    } else context.fillText(symbol, 16, 16);
    map.addImage(id, context.getImageData(0, 0, 32, 32), { pixelRatio: 2 });
  }
}
function distance(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad, dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 3958.7613 * Math.asin(Math.min(1, Math.sqrt(h)));
}
function segments(coordinates: [number, number][], checkpoints: Checkpoint[], hour: number | null) {
  const cumulative = [0];
  for (let i = 1; i < coordinates.length; i++) cumulative.push(cumulative[i - 1] + distance(coordinates[i - 1], coordinates[i]));
  return checkpoints.slice(0, -1).map((start, index) => {
    const end = checkpoints[index + 1];
    const a = pointRisk(start, hour), b = pointRisk(end, hour);
    const risk = a === "unknown" || b === "unknown" ? "unknown" : levels[Math.max(levels.indexOf(a), levels.indexOf(b))];
    const middle = coordinates.filter((_, i) => cumulative[i] > start.distance_miles && cumulative[i] < end.distance_miles);
    return { type: "Feature" as const, properties: { risk }, geometry: { type: "LineString" as const, coordinates: [[start.longitude, start.latitude], ...middle, [end.longitude, end.latitude]] } };
  });
}
export function showRoutes(map: maplibregl.Map, plan: TripPlan, selectedId: string | null, hour: number | null, fit: boolean): () => void {
  ensureWeatherIcons(map);
  const bounds = new maplibregl.LngLatBounds();
  const ids: string[] = [];
  const routes = [...plan.routes.entries()].sort((a, b) => Number(a[1].id === selectedId) - Number(b[1].id === selectedId));
  for (const [index, route] of routes) {
    const lineId = `result-route-${index}`, pointId = `result-checkpoints-${index}`;
    ids.push(lineId, pointId);
    route.geometry.coordinates.forEach((point) => bounds.extend(point));
    const selected = !selectedId || route.id === selectedId;
    map.addSource(lineId, { type: "geojson", data: { type: "FeatureCollection", features: segments(route.geometry.coordinates, route.checkpoints, hour) } });
    map.addLayer({ id: lineId, type: "line", source: lineId, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": colors, "line-width": selected ? 7 : 4, "line-opacity": selected ? 1 : 0.5 } });
    map.addSource(pointId, { type: "geojson", data: { type: "FeatureCollection", features: route.checkpoints.map((point) => ({
      type: "Feature", geometry: { type: "Point", coordinates: [point.longitude, point.latitude] },
      properties: { risk: visiblePointRisk(point, hour), icon: `weather-icon-${weatherIcon(point, hour)}`, description: `${text.route} ${index + 1} · ${hour === null ? text.eta : text.forecastHour}: ${hour === null ? new Date(point.eta).toLocaleString() : `+${hour}h`} · ${text.observedRisk}: ${(hour === null ? point : point.forecast[hour]).risk ?? text.unknown} · ${(hour === null ? point : point.forecast[hour]).missing_weather.length ? `${text.incompleteRisk} · ` : ""}${text.wind}: ${(hour === null ? point : point.forecast[hour]).weather.wind_mph ?? text.unknown} mph · ${text.rain}: ${(hour === null ? point : point.forecast[hour]).weather.rain_in_per_hour ?? text.unknown} in/hr · ${text.snow}: ${(hour === null ? point : point.forecast[hour]).weather.snow_in_per_hour ?? text.unknown} in/hr` },
    })) } });
    map.addLayer({ id: pointId, type: "circle", source: pointId, paint: { "circle-radius": selected ? 12 : 4, "circle-opacity": selected ? 1 : 0.5, "circle-stroke-opacity": selected ? 1 : 0.5, "circle-stroke-width": 2, "circle-stroke-color": "#ffffff", "circle-color": colors } });
    if (selected) map.addLayer({ id: `${pointId}-icon`, type: "symbol", source: pointId, layout: { "icon-image": ["get", "icon"], "icon-allow-overlap": true, "icon-ignore-placement": true } });
  }
  if (fit && !bounds.isEmpty()) map.fitBounds(bounds, { padding: 48, maxZoom: 12, duration: 0 });
  return () => { for (const id of ids.reverse()) { if (map.getLayer(`${id}-icon`)) map.removeLayer(`${id}-icon`); if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); } };
}
