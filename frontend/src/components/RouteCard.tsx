import type { Route } from "../api/plan";
import { messages } from "../messages";
import { CheckpointRow, MarkerLegend } from "./RouteDetails";
import { createRouteViewModel } from "./routeViewModel";

import { riskLabel } from "./checkpointWeather";

const text = messages.en;

export function RouteCard({
  route,
  index,
  recommended,
  selected,
  onSelect,
  hour,
}: {
  route: Route;
  index: number;
  recommended: boolean;
  selected: boolean;
  onSelect: () => void;
  hour: number | null;
}) {
  const view = createRouteViewModel(route, hour);
  return (
    <article className={`route-card${selected ? " is-selected" : ""}`}>
      <div className="route-card-top">
        <div>
          <h3>
            {text.route} {index + 1}
          </h3>
        </div>
        {recommended ? (
          <span className="badge">{text.recommended}</span>
        ) : (
          <span
            className={`route-eligibility ${route.eligible ? "" : "is-ineligible"}`}
          >
            {route.eligible ? text.eligible : text.ineligible}
          </span>
        )}
      </div>
      <button
        className="select-route"
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
      >
        {selected ? text.selectedRoute : text.showRoute}
      </button>
      {selected && (
        <div className="route-weather-summary">
          <strong>
            {text.checkpointHighestRisk}:{" "}
            <span className={`risk-pill risk-${view.highestRisk ?? "unknown"}`}>
              {riskLabel(view.highestRisk ?? "unknown")}
            </span>
          </strong>
          {view.hasMissingWeather && <p>{text.checkpointRiskUnavailable}</p>}
          {view.hasFreezingAir && (
            <p className="fog-warning">{text.freezingAirWarning}</p>
          )}
          {view.temperatureMissing && <p>{text.temperatureUnavailable}</p>}
          {view.hasLowVisibility && (
            <p className="fog-warning">{text.lowVisibilityForecast}</p>
          )}
          {view.hasFog && <p className="fog-warning">{text.fogForecast}</p>}
          {view.visibilityMissing && <p>{text.visibilityUnavailable}</p>}
          <MarkerLegend />
        </div>
      )}
      <div className="route-metrics">
        <div>
          <small>{text.distance}</small>
          <strong>
            {route.distance_miles.toFixed(1)} <span>{text.miles}</span>
          </strong>
        </div>
        <div>
          <small>{text.duration}</small>
          <strong>
            {(route.duration_seconds / 3600).toFixed(1)}{" "}
            <span>{text.hours}</span>
          </strong>
        </div>
        <div>
          <small>{text.checkpoints}</small>
          <strong>{route.checkpoints.length}</strong>
        </div>
      </div>
      <div className="exposure-header">
        <h4>{text.riskMiles}</h4>
        <span>{text.arrivalRiskSummary}</span>
      </div>
      <div className="risk-bar" aria-hidden="true">
        {view.riskPortions.map(({ risk, miles }) => (
          <span
            key={risk}
            className={`risk-bg-${risk}`}
            style={{
              width: `${view.routeMiles ? (miles / view.routeMiles) * 100 : 0}%`,
            }}
          />
        ))}
      </div>
      <div className="risk-breakdown">
        {view.riskPortions.map(({ risk, miles }) => (
          <div key={risk}>
            <span className={`risk-dot risk-bg-${risk}`} />
            {riskLabel(risk)}{" "}
            <strong>
              {miles.toFixed(1)} {text.miles}
            </strong>
          </div>
        ))}
      </div>
      {view.unassessedMiles > 0.01 && (
        <p className="missing-note">{text.unassessedExplanation}</p>
      )}
      {selected && view.navigation && (
        <div className="navigation-apps">
          <strong>{text.openNavigation}</strong>
          <div>
            <a
              href={`https://www.google.com/maps/dir/?${view.navigation.google}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Google Maps
            </a>
            <a
              href={`https://maps.apple.com/directions?${view.navigation.apple}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Apple Maps
            </a>
            <a
              href={`https://waze.com/ul?${view.navigation.waze}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Waze
            </a>
          </div>
          <p>{text.navigationNote}</p>
        </div>
      )}
      <details className="checkpoint-details">
        <summary>
          {text.checkpoints} <span>{route.checkpoints.length} ↓</span>
        </summary>
        {hour !== null && (
          <p className="checkpoint-snapshot-note">{text.snapshotWeatherNote}</p>
        )}
        <ol
          className="checkpoint-timeline"
          aria-label={text.checkpointTableLabel}
        >
          {route.checkpoints.map((point, pointIndex) => (
            <CheckpointRow
              key={pointIndex}
              point={point}
              index={pointIndex}
              last={pointIndex === route.checkpoints.length - 1}
              hour={hour}
            />
          ))}
        </ol>
      </details>
    </article>
  );
}
