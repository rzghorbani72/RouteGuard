import * as maplibregl from "maplibre-gl";
import type { TripPlan } from "../api/plan";
import { messages } from "../messages";

export const routeColors = ["#126baf", "#913cc1", "#bc5d0e"];
const text = messages.en;

export function showRoutes(map: maplibregl.Map, plan: TripPlan): () => void {
  const bounds = new maplibregl.LngLatBounds();
  const ids: string[] = [];
  for (const [index, route] of plan.routes.entries()) {
    const lineId = `result-route-${index}`;
    const pointId = `result-checkpoints-${index}`;
    ids.push(lineId, pointId);
    route.geometry.coordinates.forEach((point) => bounds.extend(point));
    map.addSource(lineId, { type: "geojson", data: { type: "Feature", properties: {}, geometry: route.geometry } });
    map.addLayer({ id: lineId, type: "line", source: lineId, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": routeColors[index % routeColors.length], "line-width": route.id === plan.recommended_route_id ? 6 : 4, "line-opacity": 0.9 } });
    map.addSource(pointId, { type: "geojson", data: { type: "FeatureCollection", features: route.checkpoints.map((point) => ({
      type: "Feature", geometry: { type: "Point", coordinates: [point.longitude, point.latitude] },
      properties: { risk: point.missing_weather.length ? "unknown" : point.risk ?? "unknown", description: `${text.route} ${index + 1} · ${text.eta}: ${new Date(point.eta).toLocaleString()} · ${text.risk}: ${point.missing_weather.length ? text.unknown : point.risk ?? text.unknown}` },
    })) } });
    map.addLayer({ id: pointId, type: "circle", source: pointId, paint: {
      "circle-radius": 5, "circle-stroke-width": 2, "circle-stroke-color": "#ffffff",
      "circle-color": ["match", ["get", "risk"], "low", "#16835d", "moderate", "#d8a319", "high", "#ed7e22", "severe", "#cf3030", "no_travel", "#641c35", "#66757c"],
    } });
  }
  if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 48, maxZoom: 12, duration: 0 });
  return () => {
    for (const id of ids.reverse()) {
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    }
  };
}
