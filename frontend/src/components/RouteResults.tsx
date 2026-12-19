import { FORECAST_HORIZON_HOURS, type TripPlan } from "../api/plan";
import { messages } from "../messages";

import { RouteCard } from "./RouteCard";

const text = messages.en;
const forecastSources = {
  open_meteo: { url: "https://open-meteo.com/", label: text.openMeteoForecastAttribution },
  tomorrow_io: { url: "https://www.tomorrow.io/", label: text.tomorrowForecastAttribution },
  weatherapi: { url: "https://www.weatherapi.com/", label: text.weatherApiForecastAttribution },
};

export function RouteResults({
  plan,
  selectedRouteId,
  onSelectRoute,
  forecastHour,
  onForecastHour,
}: {
  plan: TripPlan;
  selectedRouteId: string | null;
  onSelectRoute: (id: string) => void;
  forecastHour: number | null;
  onForecastHour: (hour: number | null) => void;
}) {
  const forecastSource = forecastSources[plan.weather_source ?? "open_meteo"];
  return (
    <section className="results-card" aria-labelledby="results-heading">
      <div className="results-heading">
        <div>
          <h2 id="results-heading">{text.results}</h2>
        </div>
        <span className="result-count">
          {plan.routes.length} {text.routesLabel}
        </span>
      </div>
      {plan.recommended_route_id === null && (
        <p className="recommendation-warning">{text.noRecommendation}</p>
      )}
      <div className="forecast-control">
        <strong>{text.forecastTimeline}</strong>
        <p>{text.forecastDescription}</p>
        <div className="forecast-modes">
          <button
            type="button"
            aria-pressed={forecastHour === null}
            onClick={() => onForecastHour(null)}
          >
            {text.arrivalWeather}
          </button>
        </div>
        <label htmlFor="forecast-hour">
          {text.forecastHour}:{" "}
          {forecastHour === null ? text.arrivalWeather : `+${forecastHour}h`}
        </label>
        <input
          id="forecast-hour"
          type="range"
          min="0"
          max={FORECAST_HORIZON_HOURS}
          step="1"
          value={forecastHour ?? 0}
          onChange={(event) => onForecastHour(Number(event.target.value))}
          onClick={(event) => onForecastHour(Number(event.currentTarget.value))}
          onKeyDown={(event) => {
            if (
              forecastHour === null &&
              ["Home", "ArrowLeft", "ArrowDown"].includes(event.key)
            ) {
              onForecastHour(0);
            }
          }}
        />
        <div className="forecast-range">
          <span>0h</span>
          <span>24h</span>
          <span>{FORECAST_HORIZON_HOURS}h</span>
        </div>
        {forecastHour !== null && plan.forecast_start && (
          <time>
            {new Date(
              Date.parse(plan.forecast_start) + forecastHour * 3600000,
            ).toLocaleString()}
          </time>
        )}
      </div>
      <p className="segment-note">{text.riskScope}</p>
      <p className="segment-note">
        <a href={forecastSource.url} target="_blank" rel="noreferrer">
          {forecastSource.label}
        </a>
      </p>
      <div className="route-grid">
        {plan.routes.map((route, index) => (
          <RouteCard
            key={route.id}
            route={route}
            index={index}
            recommended={route.id === plan.recommended_route_id}
            selected={route.id === selectedRouteId}
            onSelect={() => onSelectRoute(route.id)}
            hour={forecastHour}
          />
        ))}
      </div>
      <details className="limitations">
        <summary>{text.limitations}</summary>
        <ul>
          {plan.limitations.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
