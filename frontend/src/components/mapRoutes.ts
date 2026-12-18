import * as maplibregl from "maplibre-gl";
import type { Checkpoint, TripPlan } from "../api/plan";
import { messages } from "../messages";
import { weatherSymbols, type WeatherSymbol } from "./weatherSymbols";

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
  if (data.weather.temperature_c !== null && data.weather.temperature_c <= 0) return "cold";
  return "none";
}
function ensureWeatherIcons(map: maplibregl.Map): void {
  for (const [name, paths] of Object.entries(weatherSymbols)) {
    const id = `weather-icon-${name}`;
    if (map.hasImage(id)) continue;
    const canvas = document.createElement("canvas");
    canvas.width = 32; canvas.height = 32;
    const context = canvas.getContext("2d");
    if (!context) continue;
    context.scale(32 / 24, 32 / 24);
    context.strokeStyle = "#fff"; context.lineWidth = 2; context.lineCap = "round"; context.lineJoin = "round";
    for (const path of paths) context.stroke(new Path2D(path));
    map.addImage(id, context.getImageData(0, 0, 32, 32), { pixelRatio: 2 });
  }
}
function mapValue(value: number | null, unit: string): string {
  return value === null ? text.unknown : `${Number(value.toFixed(2))} ${unit}`;
}
function checkpointLabel(point: Checkpoint, hour: number | null): HTMLElement {
  const data = hour === null ? point : point.forecast[hour];
  const container = document.createElement("div");
  container.className = "map-weather-label";
  container.setAttribute("aria-hidden", "true");
  const header = document.createElement("div");
  header.className = "map-weather-label-header";
  const time = document.createElement("span");
  time.textContent = hour === null ? `${text.eta}: ${new Date(point.eta).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}` : `${text.forecastHour}: +${hour}h`;
  const risk = document.createElement("strong");
  const name = visiblePointRisk(point, hour);
  risk.textContent = (text.riskLabels as Record<string, string>)[name] ?? text.unknown;
  risk.className = `map-label-risk risk-${name}`;
  header.append(time, risk);
  container.append(header);
  const grid = document.createElement("div");
  grid.className = "map-weather-label-grid";
  const rows: [WeatherSymbol, string, string][] = [
    ["wind", text.wind, mapValue(data.weather.wind_mph, "mph")],
    ["rain", text.rain, mapValue(data.weather.rain_in_per_hour, "in/hr")],
    ["snow", text.snow, mapValue(data.weather.snow_in_per_hour, "in/hr")],
    ["visibility", text.visibility, mapValue(data.weather.visibility_m === null ? null : data.weather.visibility_m / 1609.344, text.miles)],
    ["cold", text.temperature, mapValue(data.weather.temperature_c, "°C")],
  ];
  for (const [icon, label, value] of rows) {
    const row = document.createElement("span");
    row.title = label;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2"); svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
    for (const path of weatherSymbols[icon]) { const element = document.createElementNS("http://www.w3.org/2000/svg", "path"); element.setAttribute("d", path); svg.append(element); }
    row.append(svg, document.createTextNode(value));
    grid.append(row);
  }
  container.append(grid);
  if (data.missing_weather.length || data.weather.visibility_m === null || data.weather.temperature_c === null || (data.weather.temperature_c !== null && data.weather.temperature_c <= 0) || data.weather.weather_code === 45 || data.weather.weather_code === 48 || (data.weather.visibility_m !== null && data.weather.visibility_m <= 402.336)) {
    const note = document.createElement("div"); note.className = "map-weather-label-note";
    const notes = [data.missing_weather.length ? text.incompleteRisk : "", data.weather.visibility_m === null ? text.visibilityUnavailable : "", data.weather.temperature_c === null ? text.temperatureUnavailable : "", data.weather.temperature_c !== null && data.weather.temperature_c <= 0 ? text.freezingAirWarning : "", data.weather.weather_code === 45 || data.weather.weather_code === 48 ? text.fogForecast : "", data.weather.visibility_m !== null && data.weather.visibility_m <= 402.336 ? text.lowVisibilityForecast : ""];
    note.textContent = notes.filter(Boolean).join(" · "); container.append(note);
  }
  return container;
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
    const risk = segmentRisk(start, end, hour);
    const middle = coordinates.filter((_, i) => cumulative[i] > start.distance_miles && cumulative[i] < end.distance_miles);
    return { type: "Feature" as const, properties: { risk }, geometry: { type: "LineString" as const, coordinates: [[start.longitude, start.latitude], ...middle, [end.longitude, end.latitude]] } };
  });
}
function segmentRisk(start: Checkpoint, end: Checkpoint, hour: number | null): string {
  const a = pointRisk(start, hour), b = pointRisk(end, hour);
  return a === "unknown" || b === "unknown" ? "unknown" : levels[Math.max(levels.indexOf(a), levels.indexOf(b))];
}
function pointFeatures(checkpoints: Checkpoint[], index: number, hour: number | null): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return { type: "FeatureCollection", features: checkpoints.map((point) => {
    const data = hour === null ? point : point.forecast[hour];
    return {
      type: "Feature", geometry: { type: "Point", coordinates: [point.longitude, point.latitude] },
      properties: { risk: visiblePointRisk(point, hour), icon: `weather-icon-${weatherIcon(point, hour)}`, description: `${text.route} ${index + 1} · ${hour === null ? text.eta : text.forecastHour}: ${hour === null ? new Date(point.eta).toLocaleString() : `+${hour}h`} · ${text.observedRisk}: ${data.risk ?? text.unknown} · ${data.missing_weather.length ? `${text.incompleteRisk} · ` : ""}${text.wind}: ${data.weather.wind_mph ?? text.unknown} mph · ${text.rain}: ${data.weather.rain_in_per_hour ?? text.unknown} in/hr · ${text.snow}: ${data.weather.snow_in_per_hour ?? text.unknown} in/hr` },
    };
  }) };
}
export function showRoutes(map: maplibregl.Map, plan: TripPlan, selectedId: string | null, hour: number | null, fit: boolean) {
  ensureWeatherIcons(map);
  const bounds = new maplibregl.LngLatBounds();
  const ids: string[] = [];
  const labels: { marker: maplibregl.Marker; element: HTMLElement; point: Checkpoint }[] = [];
  const routeSegments = plan.routes.map((route) => segments(route.geometry.coordinates, route.checkpoints, hour));
  for (const [index, route] of plan.routes.entries()) {
    const lineId = `result-route-${index}`, pointId = `result-checkpoints-${index}`;
    ids.push(lineId, pointId);
    route.geometry.coordinates.forEach((point) => bounds.extend(point));
    const selected = !selectedId || route.id === selectedId;
    map.addSource(lineId, { type: "geojson", data: { type: "FeatureCollection", features: routeSegments[index] } });
    map.addLayer({ id: lineId, type: "line", source: lineId, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": colors, "line-width": selected ? 7 : 4, "line-opacity": selected ? 1 : 0.5 } });
    map.addSource(pointId, { type: "geojson", data: pointFeatures(route.checkpoints, index, hour) });
    map.addLayer({ id: pointId, type: "circle", source: pointId, paint: { "circle-radius": selected ? 12 : 4, "circle-opacity": selected ? 1 : 0.5, "circle-stroke-opacity": selected ? 1 : 0.5, "circle-stroke-width": 2, "circle-stroke-color": "#ffffff", "circle-color": colors } });
    map.addLayer({ id: `${pointId}-icon`, type: "symbol", source: pointId, layout: { "icon-image": ["get", "icon"], "icon-allow-overlap": true, "icon-ignore-placement": true, visibility: selected ? "visible" : "none" } });
  }
  function styleSelection(): void {
    const routes = [...plan.routes.entries()].sort((a, b) => Number(a[1].id === selectedId) - Number(b[1].id === selectedId));
    labels.splice(0).forEach(({ marker }) => marker.remove());
    for (const [index, route] of routes) {
      const lineId = `result-route-${index}`, pointId = `result-checkpoints-${index}`;
      const selected = !selectedId || route.id === selectedId;
      map.setPaintProperty(lineId, "line-width", selected ? 7 : 4);
      map.setPaintProperty(lineId, "line-opacity", selected ? 1 : 0.5);
      map.setPaintProperty(pointId, "circle-radius", selected ? 12 : 4);
      map.setPaintProperty(pointId, "circle-opacity", selected ? 1 : 0.5);
      map.setPaintProperty(pointId, "circle-stroke-opacity", selected ? 1 : 0.5);
      map.setLayoutProperty(`${pointId}-icon`, "visibility", selected ? "visible" : "none");
      map.moveLayer(lineId);
      map.moveLayer(pointId);
      map.moveLayer(`${pointId}-icon`);
      if (selected) for (const point of route.checkpoints) {
        const element = checkpointLabel(point, hour);
        const marker = new maplibregl.Marker({ element, anchor: "left", offset: [16, 0] }).setLngLat([point.longitude, point.latitude]).addTo(map);
        labels.push({ marker, element, point });
      }
    }
  }
  styleSelection();
  if (fit && !bounds.isEmpty()) map.fitBounds(bounds, { padding: 48, maxZoom: 12, duration: 0 });
  const arrangeLabels = () => {
    const occupied: { left: number; top: number; right: number; bottom: number }[] = [];
    const canvas = map.getCanvas();
    for (const { element, point } of labels) {
      const position = map.project([point.longitude, point.latitude]);
      const width = element.offsetWidth, height = element.offsetHeight;
      const box = { left: position.x + 16, top: position.y - height / 2, right: position.x + 16 + width, bottom: position.y + height / 2 };
      const visible = box.right <= canvas.clientWidth && box.left >= 0 && box.top >= 0 && box.bottom <= canvas.clientHeight && !occupied.some((other) => box.left < other.right + 8 && box.right + 8 > other.left && box.top < other.bottom + 8 && box.bottom + 8 > other.top);
      element.style.visibility = visible ? "visible" : "hidden";
      if (visible) occupied.push(box);
    }
  };
  arrangeLabels();
  map.on("moveend", arrangeLabels); map.on("resize", arrangeLabels);
  return {
    update(nextSelectedId: string | null, nextHour: number | null) {
      const hourChanged = hour !== nextHour;
      const selectionChanged = selectedId !== nextSelectedId;
      if (!hourChanged && !selectionChanged) return;
      hour = nextHour;
      selectedId = nextSelectedId;
      if (hourChanged) {
        for (const [index, route] of plan.routes.entries()) {
          const features = routeSegments[index].map((feature, i) => ({ ...feature, properties: { risk: segmentRisk(route.checkpoints[i], route.checkpoints[i + 1], hour) } }));
          map.getSource<maplibregl.GeoJSONSource>(`result-route-${index}`)?.setData({ type: "FeatureCollection", features });
          map.getSource<maplibregl.GeoJSONSource>(`result-checkpoints-${index}`)?.setData(pointFeatures(route.checkpoints, index, hour));
        }
      }
      if (selectionChanged) styleSelection();
      else if (hourChanged) for (const { element, point } of labels) {
        element.replaceChildren(...checkpointLabel(point, hour).childNodes);
      }
      arrangeLabels();
    },
    dispose() {
      map.off("moveend", arrangeLabels); map.off("resize", arrangeLabels);
      labels.forEach(({ marker }) => marker.remove());
      for (const id of ids.reverse()) { if (map.getLayer(`${id}-icon`)) map.removeLayer(`${id}-icon`); if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); }
    },
  };
}
