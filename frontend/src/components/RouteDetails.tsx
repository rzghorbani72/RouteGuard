import type { Checkpoint } from "../api/plan";
import { messages } from "../messages";
import { weatherSymbols, type WeatherSymbol } from "./weatherSymbols";

const text = messages.en;
const markerLegend: { icon: WeatherSymbol; label: string }[] = [
  { icon: "visibility", label: text.markerVisibility },
  { icon: "fog", label: text.markerFog },
  { icon: "rain", label: text.markerRain },
  { icon: "snow", label: text.markerSnow },
  { icon: "wind", label: text.markerWind },
  { icon: "none", label: text.markerNone },
  { icon: "cold", label: text.markerCold },
  { icon: "unknown", label: text.markerUnknown },
];

export function MarkerLegend() {
  return (
    <details className="weather-symbols">
      <summary>{text.weatherMarkerLegend}</summary>
      <ul>
        {markerLegend.map(({ icon, label }) => (
          <li key={icon}>
            <span className="weather-symbol-icon" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {weatherSymbols[icon].map((path) => (
                  <path key={path} d={path} />
                ))}
              </svg>
            </span>
            <span>{label}</span>
          </li>
        ))}
      </ul>
      <p>{text.markerColorNote}</p>
    </details>
  );
}

export function riskName(risk: string): string {
  const labels: Record<string, string> = text.riskLabels;
  return labels[risk] ?? text.unknown;
}

export function measurement(value: number | null, unit: string): string {
  return value === null ? text.unknown : `${value.toFixed(2)} ${unit}`;
}

export function CheckpointRow({
  point,
  index,
  last,
  hour,
}: {
  point: Checkpoint;
  index: number;
  last: boolean;
  hour: number | null;
}) {
  const data = hour === null ? point : point.forecast[hour];
  const risk =
    data.missing_weather.length && (!data.risk || data.risk === "low")
      ? "unknown"
      : (data.risk ?? "unknown");
  return (
    <li className={`timeline-checkpoint timeline-risk-${risk}`}>
      <span className={`timeline-marker risk-bg-${risk}`} aria-hidden="true">
        {(
          {
            low: "●",
            moderate: "◆",
            high: "▲",
            severe: "!",
            no_travel: "×",
            unknown: "?",
          } as Record<string, string>
        )[risk] ?? "?"}
      </span>
      <div className="timeline-heading">
        <strong>
          {index === 0
            ? text.checkpointStart
            : last
              ? text.checkpointEnd
              : `${text.checkpointNumber} ${index + 1}`}
        </strong>
        <span className={`risk-pill risk-${risk}`}>
          {data.missing_weather.length && risk !== "unknown"
            ? `${text.observedRisk}: `
            : ""}
          {riskName(risk)}
        </span>
      </div>
      <div className="timeline-meta">
        <span>
          {point.distance_miles.toFixed(1)} {text.miles}
        </span>
        <span>
          {text.eta}:{" "}
          <time dateTime={point.eta}>
            {new Date(point.eta).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
        </span>
      </div>
      <div className="timeline-weather">
        <span>
          {text.wind}:{" "}
          <strong>{measurement(data.weather.wind_mph, "mph")}</strong>
        </span>
        <span>
          {text.rain}:{" "}
          <strong>{measurement(data.weather.rain_in_per_hour, "in/hr")}</strong>
        </span>
        <span>
          {text.snow}:{" "}
          <strong>{measurement(data.weather.snow_in_per_hour, "in/hr")}</strong>
        </span>
      </div>
      <div className="timeline-visibility">
        {text.visibility}:{" "}
        {data.weather.visibility_m === null
          ? text.unknown
          : `${(data.weather.visibility_m / 1609.344).toFixed(1)} ${text.miles}`}
      </div>
      <div className="timeline-visibility">
        {text.temperature}:{" "}
        {data.weather.temperature_c === null
          ? text.unknown
          : `${data.weather.temperature_c.toFixed(1)} °C`}
      </div>
      {data.weather.temperature_c !== null &&
        data.weather.temperature_c <= 0 && (
          <p className="fog-warning">{text.freezingAirWarning}</p>
        )}
      {data.weather.visibility_m !== null &&
        data.weather.visibility_m <= 402.336 && (
          <p className="fog-warning">{text.lowVisibilityForecast}</p>
        )}
      {(data.weather.weather_code === 45 ||
        data.weather.weather_code === 48) && (
        <p className="fog-warning">{text.fogForecast}</p>
      )}
      {data.missing_weather.length > 0 && (
        <p className="checkpoint-missing">
          {text.incompleteRisk}. {text.missing}:{" "}
          {data.missing_weather.join(", ")}
        </p>
      )}
    </li>
  );
}

