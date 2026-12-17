import type { Checkpoint, Route, TripPlan } from "../api/plan";
import { messages } from "../messages";
import { routeColors } from "./mapRoutes";

const text = messages.en;
const risks = ["low", "moderate", "high", "severe", "no_travel"] as const;

function riskName(risk: string): string {
  const labels: Record<string, string> = text.riskLabels;
  return labels[risk] ?? text.unknown;
}

function measurement(value: number | null, unit: string): string {
  return value === null ? text.unknown : `${value.toFixed(2)} ${unit}`;
}

function CheckpointCard({ point, index }: { point: Checkpoint; index: number }) {
  const risk = point.missing_weather.length ? "unknown" : point.risk ?? "unknown";
  return <li className="checkpoint-card">
    <div className="checkpoint-header"><span className="checkpoint-number">{String(index + 1).padStart(2, "0")}</span><div><strong>{point.distance_miles.toFixed(1)} {text.miles}</strong><span>{new Date(point.eta).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span></div><span className={`risk-pill risk-${risk}`}>{riskName(risk)}</span></div>
    <div className="weather-grid">
      <div><span aria-hidden="true">↝</span><small>{text.wind}</small><strong>{measurement(point.weather.wind_mph, "mph")}</strong></div>
      <div><span aria-hidden="true">☂</span><small>{text.rain}</small><strong>{measurement(point.weather.rain_in_per_hour, "in/hr")}</strong></div>
      <div><span aria-hidden="true">❄</span><small>{text.snow}</small><strong>{measurement(point.weather.snow_in_per_hour, "in/hr")}</strong></div>
    </div>
    {point.missing_weather.length > 0 && <p className="missing-note">{text.missing}: {point.missing_weather.join(", ")}</p>}
  </li>;
}

function RouteCard({ route, index, recommended }: { route: Route; index: number; recommended: boolean }) {
  const assessed = risks.reduce((total, risk) => total + (route.miles_by_risk[risk] ?? 0), 0);
  const geometryDistance = route.checkpoints.at(-1)?.distance_miles ?? 0;
  const unassessed = Math.max(0, geometryDistance - assessed);
  const portions = [...risks.map((risk) => ({ risk, miles: route.miles_by_risk[risk] ?? 0 })), { risk: "unknown", miles: unassessed }];
  return <article className="route-card">
    <div className="route-card-top"><div><span className="route-swatch" style={{ backgroundColor: routeColors[index % routeColors.length] }} aria-hidden="true" /><h3>{text.route} {index + 1}</h3></div>{recommended ? <span className="badge">{text.recommended}</span> : <span className={`route-eligibility ${route.eligible ? "" : "is-ineligible"}`}>{route.eligible ? text.eligible : text.ineligible}</span>}</div>
    <div className="route-metrics"><div><small>{text.distance}</small><strong>{route.distance_miles.toFixed(1)} <span>{text.miles}</span></strong></div><div><small>{text.duration}</small><strong>{(route.duration_seconds / 3600).toFixed(1)} <span>{text.hours}</span></strong></div><div><small>{text.checkpoints}</small><strong>{route.checkpoints.length}</strong></div></div>
    <div className="exposure-header"><h4>{text.riskMiles}</h4><span>{text.riskEstimate}</span></div>
    <div className="risk-bar" aria-hidden="true">{portions.map(({ risk, miles }) => <span key={risk} className={`risk-bg-${risk}`} style={{ width: `${geometryDistance ? miles / geometryDistance * 100 : 0}%` }} />)}</div>
    <div className="risk-breakdown">{portions.map(({ risk, miles }) => <div key={risk}><span className={`risk-dot risk-bg-${risk}`} />{riskName(risk)} <strong>{miles.toFixed(1)} {text.miles}</strong></div>)}</div>
    {unassessed > 0.01 && <p className="missing-note">{text.unassessedExplanation}</p>}
    <details className="checkpoint-details"><summary>{text.checkpoints} <span>{route.checkpoints.length} ↓</span></summary><ol className="checkpoint-grid">{route.checkpoints.map((point, pointIndex) => <CheckpointCard key={pointIndex} point={point} index={pointIndex} />)}</ol></details>
  </article>;
}

export function RouteResults({ plan }: { plan: TripPlan }) {
  return <section className="results-card" aria-labelledby="results-heading">
    <div className="results-heading"><div><p className="section-kicker">{text.analysisLabel}</p><h2 id="results-heading">{text.results}</h2><p>{text.analysisDescription}</p></div><span className="result-count">{plan.routes.length} {text.routesLabel}</span></div>
    {plan.recommended_route_id === null && <p className="recommendation-warning">{text.noRecommendation}</p>}
    <div className="route-grid">{plan.routes.map((route, index) => <RouteCard key={route.id} route={route} index={index} recommended={route.id === plan.recommended_route_id} />)}</div>
    <details className="limitations"><summary>{text.limitations}</summary><ul>{plan.limitations.map((item) => <li key={item}>{item}</li>)}</ul></details>
  </section>;
}
