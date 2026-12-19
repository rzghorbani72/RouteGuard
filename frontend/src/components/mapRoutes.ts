import * as maplibregl from "maplibre-gl";
import type { Checkpoint, TripPlan } from "../api/plan";
import { messages } from "../messages";
import {
  createCheckpointLabel,
  ensureWeatherIcons,
  getWeatherIcon,
} from "./mapWeatherMarkers";

import {
  checkpointWeather,
  displayRisk,
  riskLevels,
} from "./checkpointWeather";

const text = messages.en;
const riskColorExpression: maplibregl.ExpressionSpecification = [
  "match",
  ["get", "risk"],
  "low",
  "#16835d",
  "moderate",
  "#b07800",
  "high",
  "#d85c00",
  "severe",
  "#cf3030",
  "no_travel",
  "#641c35",
  "#66757c",
];

function completeCheckpointRisk(
  checkpoint: Checkpoint,
  hour: number | null,
): string {
  const conditions = checkpointWeather(checkpoint, hour);
  return conditions.missing_weather.length
    ? "unknown"
    : displayRisk(conditions);
}

function greatCircleDistanceMiles(
  a: [number, number],
  b: [number, number],
): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad,
    dLon = (b[0] - a[0]) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 3958.7613 * Math.asin(Math.min(1, Math.sqrt(h)));
}
function createRouteSegmentFeatures(
  coordinates: [number, number][],
  checkpoints: Checkpoint[],
  hour: number | null,
) {
  const cumulative = [0];
  for (let i = 1; i < coordinates.length; i++)
    cumulative.push(
      cumulative[i - 1] +
        greatCircleDistanceMiles(coordinates[i - 1], coordinates[i]),
    );
  return checkpoints.slice(0, -1).map((start, index) => {
    const end = checkpoints[index + 1];
    const risk = segmentRisk(start, end, hour);
    const middle = coordinates.filter(
      (_, i) =>
        cumulative[i] > start.distance_miles &&
        cumulative[i] < end.distance_miles,
    );
    return {
      type: "Feature" as const,
      properties: { risk },
      geometry: {
        type: "LineString" as const,
        coordinates: [
          [start.longitude, start.latitude],
          ...middle,
          [end.longitude, end.latitude],
        ],
      },
    };
  });
}
function segmentRisk(
  start: Checkpoint,
  end: Checkpoint,
  hour: number | null,
): string {
  const startRisk = completeCheckpointRisk(start, hour);
  const endRisk = completeCheckpointRisk(end, hour);
  if (startRisk === "unknown" || endRisk === "unknown") return "unknown";
  return riskLevels[
    Math.max(riskLevels.indexOf(startRisk), riskLevels.indexOf(endRisk))
  ];
}
function createCheckpointFeatures(
  checkpoints: Checkpoint[],
  index: number,
  hour: number | null,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: checkpoints.map((point) => {
      const data = checkpointWeather(point, hour);
      return {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [point.longitude, point.latitude],
        },
        properties: {
          risk: displayRisk(data),
          icon: `weather-icon-${getWeatherIcon(point, hour)}`,
          description: `${text.route} ${index + 1} · ${hour === null ? text.eta : text.forecastHour}: ${hour === null ? new Date(point.eta).toLocaleString() : `+${hour}h`} · ${text.observedRisk}: ${data.risk ?? text.unknown} · ${data.missing_weather.length ? `${text.incompleteRisk} · ` : ""}${text.wind}: ${data.weather.wind_mph ?? text.unknown} mph · ${text.rain}: ${data.weather.rain_in_per_hour ?? text.unknown} in/hr · ${text.snow}: ${data.weather.snow_in_per_hour ?? text.unknown} in/hr`,
        },
      };
    }),
  };
}
export function mountRouteOverlay(
  map: maplibregl.Map,
  plan: TripPlan,
  selectedId: string | null,
  hour: number | null,
  fit: boolean,
) {
  ensureWeatherIcons(map);
  const bounds = new maplibregl.LngLatBounds();
  const ids: string[] = [];
  const labels: {
    marker: maplibregl.Marker;
    element: HTMLElement;
    point: Checkpoint;
  }[] = [];
  const routeSegments = plan.routes.map((route) =>
    createRouteSegmentFeatures(
      route.geometry.coordinates,
      route.checkpoints,
      hour,
    ),
  );
  for (const [index, route] of plan.routes.entries()) {
    const lineId = `result-route-${index}`,
      pointId = `result-checkpoints-${index}`;
    ids.push(lineId, pointId);
    route.geometry.coordinates.forEach((point) => bounds.extend(point));
    const selected = !selectedId || route.id === selectedId;
    map.addSource(lineId, {
      type: "geojson",
      data: { type: "FeatureCollection", features: routeSegments[index] },
    });
    map.addLayer({
      id: lineId,
      type: "line",
      source: lineId,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": riskColorExpression,
        "line-width": selected ? 7 : 4,
        "line-opacity": selected ? 1 : 0.5,
      },
    });
    map.addSource(pointId, {
      type: "geojson",
      data: createCheckpointFeatures(route.checkpoints, index, hour),
    });
    map.addLayer({
      id: pointId,
      type: "circle",
      source: pointId,
      paint: {
        "circle-radius": selected ? 12 : 4,
        "circle-opacity": selected ? 1 : 0.5,
        "circle-stroke-opacity": selected ? 1 : 0.5,
        "circle-stroke-width": 2,
        "circle-stroke-color": "#ffffff",
        "circle-color": riskColorExpression,
      },
    });
    map.addLayer({
      id: `${pointId}-icon`,
      type: "symbol",
      source: pointId,
      layout: {
        "icon-image": ["get", "icon"],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        visibility: selected ? "visible" : "none",
      },
    });
  }
  function applyRouteSelection(): void {
    const routes = [...plan.routes.entries()].sort(
      (a, b) => Number(a[1].id === selectedId) - Number(b[1].id === selectedId),
    );
    labels.splice(0).forEach(({ marker }) => marker.remove());
    for (const [index, route] of routes) {
      const lineId = `result-route-${index}`,
        pointId = `result-checkpoints-${index}`;
      const selected = !selectedId || route.id === selectedId;
      map.setPaintProperty(lineId, "line-width", selected ? 7 : 4);
      map.setPaintProperty(lineId, "line-opacity", selected ? 1 : 0.5);
      map.setPaintProperty(pointId, "circle-radius", selected ? 12 : 4);
      map.setPaintProperty(pointId, "circle-opacity", selected ? 1 : 0.5);
      map.setPaintProperty(
        pointId,
        "circle-stroke-opacity",
        selected ? 1 : 0.5,
      );
      map.setLayoutProperty(
        `${pointId}-icon`,
        "visibility",
        selected ? "visible" : "none",
      );
      map.moveLayer(lineId);
      map.moveLayer(pointId);
      map.moveLayer(`${pointId}-icon`);
      if (selected)
        for (const point of route.checkpoints) {
          const element = createCheckpointLabel(point, hour);
          const marker = new maplibregl.Marker({
            element,
            anchor: "left",
            offset: [16, 0],
          })
            .setLngLat([point.longitude, point.latitude])
            .addTo(map);
          labels.push({ marker, element, point });
        }
    }
  }
  applyRouteSelection();
  if (fit && !bounds.isEmpty())
    map.fitBounds(bounds, { padding: 48, maxZoom: 12, duration: 0 });
  const arrangeLabels = () => {
    const occupied: {
      left: number;
      top: number;
      right: number;
      bottom: number;
    }[] = [];
    const canvas = map.getCanvas();
    for (const { element, point } of labels) {
      const position = map.project([point.longitude, point.latitude]);
      const width = element.offsetWidth,
        height = element.offsetHeight;
      const box = {
        left: position.x + 16,
        top: position.y - height / 2,
        right: position.x + 16 + width,
        bottom: position.y + height / 2,
      };
      const visible =
        box.right <= canvas.clientWidth &&
        box.left >= 0 &&
        box.top >= 0 &&
        box.bottom <= canvas.clientHeight &&
        !occupied.some(
          (other) =>
            box.left < other.right + 8 &&
            box.right + 8 > other.left &&
            box.top < other.bottom + 8 &&
            box.bottom + 8 > other.top,
        );
      element.style.visibility = visible ? "visible" : "hidden";
      if (visible) occupied.push(box);
    }
  };
  arrangeLabels();
  map.on("moveend", arrangeLabels);
  map.on("resize", arrangeLabels);
  return {
    update(nextSelectedId: string | null, nextHour: number | null) {
      const hourChanged = hour !== nextHour;
      const selectionChanged = selectedId !== nextSelectedId;
      if (!hourChanged && !selectionChanged) return;
      hour = nextHour;
      selectedId = nextSelectedId;
      if (hourChanged) {
        for (const [index, route] of plan.routes.entries()) {
          const features = routeSegments[index].map((feature, i) => ({
            ...feature,
            properties: {
              risk: segmentRisk(
                route.checkpoints[i],
                route.checkpoints[i + 1],
                hour,
              ),
            },
          }));
          map
            .getSource<maplibregl.GeoJSONSource>(`result-route-${index}`)
            ?.setData({ type: "FeatureCollection", features });
          map
            .getSource<maplibregl.GeoJSONSource>(`result-checkpoints-${index}`)
            ?.setData(createCheckpointFeatures(route.checkpoints, index, hour));
        }
      }
      if (selectionChanged) applyRouteSelection();
      else if (hourChanged)
        for (const { element, point } of labels) {
          element.replaceChildren(
            ...createCheckpointLabel(point, hour).childNodes,
          );
        }
      arrangeLabels();
    },
    dispose() {
      map.off("moveend", arrangeLabels);
      map.off("resize", arrangeLabels);
      labels.forEach(({ marker }) => marker.remove());
      for (const id of ids.reverse()) {
        if (map.getLayer(`${id}-icon`)) map.removeLayer(`${id}-icon`);
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
      }
    },
  };
}
