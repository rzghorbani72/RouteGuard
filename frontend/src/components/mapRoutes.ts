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
      properties: { risk: pointRisk(point, hour), description: `${text.route} ${index + 1} · ${hour === null ? text.eta : text.forecastHour}: ${hour === null ? new Date(point.eta).toLocaleString() : `+${hour}h`} · ${text.risk}: ${pointRisk(point, hour)}` },
    })) } });
    map.addLayer({ id: pointId, type: "circle", source: pointId, paint: { "circle-radius": selected ? 5 : 3, "circle-opacity": selected ? 1 : 0.5, "circle-stroke-opacity": selected ? 1 : 0.5, "circle-stroke-width": 2, "circle-stroke-color": "#ffffff", "circle-color": colors } });
  }
  if (fit && !bounds.isEmpty()) map.fitBounds(bounds, { padding: 48, maxZoom: 12, duration: 0 });
  return () => { for (const id of ids.reverse()) { if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); } };
}
