import type { Map } from "maplibre-gl";
import type { Checkpoint } from "../api/plan";
import { messages } from "../messages";
import { weatherSymbols, type WeatherSymbol } from "./weatherSymbols";
import {
  checkpointWeather,
  displayRisk,
  riskLabel,
  hasFog,
  hasFreezingAir,
  hasLowVisibility,
} from "./checkpointWeather";

const text = messages.en;

export function getWeatherIcon(
  point: Checkpoint,
  hour: number | null,
): WeatherSymbol {
  const data = checkpointWeather(point, hour);
  if (!data) return "unknown";
  if (hasLowVisibility(data.weather)) return "visibility";
  if (hasFog(data.weather)) return "fog";
  if (data.missing_weather.length) return "unknown";
  if ((data.weather.snow_in_per_hour ?? 0) > 0) return "snow";
  if ((data.weather.rain_in_per_hour ?? 0) > 0) return "rain";
  if ((data.weather.wind_mph ?? 0) >= 25) return "wind";
  if (hasFreezingAir(data.weather)) return "cold";
  return "none";
}
export function ensureWeatherIcons(map: Map): void {
  for (const [name, paths] of Object.entries(weatherSymbols)) {
    const id = `weather-icon-${name}`;
    if (map.hasImage(id)) continue;
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext("2d");
    if (!context) continue;
    context.scale(32 / 24, 32 / 24);
    context.strokeStyle = "#fff";
    context.lineWidth = 2;
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const path of paths) context.stroke(new Path2D(path));
    map.addImage(id, context.getImageData(0, 0, 32, 32), { pixelRatio: 2 });
  }
}
function formatMapMeasurement(value: number | null, unit: string): string {
  return value === null ? text.unknown : `${Number(value.toFixed(2))} ${unit}`;
}
export function createCheckpointLabel(
  point: Checkpoint,
  hour: number | null,
): HTMLElement {
  const data = checkpointWeather(point, hour);
  const container = document.createElement("div");
  container.className = "map-weather-label";
  container.setAttribute("aria-hidden", "true");
  const header = document.createElement("div");
  header.className = "map-weather-label-header";
  const time = document.createElement("span");
  time.textContent =
    hour === null
      ? `${text.eta}: ${new Date(point.eta).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}`
      : `${text.forecastHour}: +${hour}h`;
  const risk = document.createElement("strong");
  const name = displayRisk(data);
  risk.textContent = riskLabel(name);
  risk.className = `map-label-risk risk-${name}`;
  header.append(time, risk);
  container.append(header);
  const grid = document.createElement("div");
  grid.className = "map-weather-label-grid";
  const rows: [WeatherSymbol, string, string][] = [
    ["wind", text.wind, formatMapMeasurement(data.weather.wind_mph, "mph")],
    [
      "rain",
      text.rain,
      formatMapMeasurement(data.weather.rain_in_per_hour, "in/hr"),
    ],
    [
      "snow",
      text.snow,
      formatMapMeasurement(data.weather.snow_in_per_hour, "in/hr"),
    ],
    [
      "visibility",
      text.visibility,
      formatMapMeasurement(
        data.weather.visibility_m === null
          ? null
          : data.weather.visibility_m / 1609.344,
        text.miles,
      ),
    ],
    [
      "cold",
      text.temperature,
      formatMapMeasurement(data.weather.temperature_c, "°C"),
    ],
  ];
  for (const [icon, label, value] of rows) {
    const row = document.createElement("span");
    row.title = label;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    for (const path of weatherSymbols[icon]) {
      const element = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "path",
      );
      element.setAttribute("d", path);
      svg.append(element);
    }
    row.append(svg, document.createTextNode(value));
    grid.append(row);
  }
  container.append(grid);
  const notes = [
    data.missing_weather.length ? text.incompleteRisk : "",
    data.weather.visibility_m === null ? text.visibilityUnavailable : "",
    data.weather.temperature_c === null ? text.temperatureUnavailable : "",
    hasFreezingAir(data.weather) ? text.freezingAirWarning : "",
    hasFog(data.weather) ? text.fogForecast : "",
    hasLowVisibility(data.weather) ? text.lowVisibilityForecast : "",
  ].filter(Boolean);
  if (notes.length) {
    const note = document.createElement("div");
    note.className = "map-weather-label-note";
    note.textContent = notes.join(" · ");
    container.append(note);
  }
  return container;
}
