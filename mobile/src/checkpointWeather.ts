import type { Checkpoint, Forecast, Weather } from "./api/plan";
import { messages } from "./messages";

const text = messages.en;

export const riskLevels: readonly string[] = [
  "low",
  "moderate",
  "high",
  "severe",
  "no_travel",
];
const DENSE_FOG_VISIBILITY_METERS = 402.336;

export function checkpointWeather(
  checkpoint: Checkpoint,
  forecastHour: number | null,
): Forecast {
  return forecastHour === null ? checkpoint : checkpoint.forecast[forecastHour];
}

export function displayRisk(conditions: Forecast): string {
  const { risk, missing_weather } = conditions;
  if (risk === null || !riskLevels.includes(risk)) return "unknown";
  if (risk === "low" && missing_weather.length > 0) return "unknown";
  return risk;
}

export function riskLabel(risk: string): string {
  const labels: Record<string, string> = text.riskLabels;
  return labels[risk] ?? text.unknown;
}

export function hasFog(weather: Weather): boolean {
  return weather.weather_code === 45 || weather.weather_code === 48;
}

export function hasLowVisibility(weather: Weather): boolean {
  return (
    weather.visibility_m !== null &&
    weather.visibility_m <= DENSE_FOG_VISIBILITY_METERS
  );
}

export function hasFreezingAir(weather: Weather): boolean {
  return weather.temperature_c !== null && weather.temperature_c <= 0;
}

export const riskColors: Record<string, string> = {
  low: "#16835d",
  moderate: "#a16d00",
  high: "#d85c00",
  severe: "#cf3030",
  no_travel: "#641c35",
  unknown: "#66757c",
};
