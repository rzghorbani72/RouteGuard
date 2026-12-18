import type { Checkpoint, Route, TripPlan } from "../api/plan";
import { messages } from "../messages";

const text = messages.en;
const risks = ["low", "moderate", "high", "severe", "no_travel"] as const;

function riskName(risk: string): string {
  const labels: Record<string, string> = text.riskLabels;
  return labels[risk] ?? text.unknown;
}

function measurement(value: number | null, unit: string): string {
  return value === null ? text.unknown : `${value.toFixed(2)} ${unit}`;
}

function CheckpointRow({ point, index, last, hour }: { point: Checkpoint; index: number; last: boolean; hour: number | null }) {
  const data = hour === null ? point : point.forecast[hour];
  const risk = data.missing_weather.length ? "unknown" : data.risk ?? "unknown";
  return <tr>
    <th scope="row"><strong>{index === 0 ? text.checkpointStart : last ? text.checkpointEnd : `${text.checkpointNumber} ${index + 1}`}</strong><span>{point.distance_miles.toFixed(1)} {text.miles}</span></th>
    <td><time dateTime={point.eta}>{new Date(point.eta).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time></td>
    <td><span className="checkpoint-weather">{text.wind}: {measurement(data.weather.wind_mph, "mph")}</span><span className="checkpoint-weather">{text.rain}: {measurement(data.weather.rain_in_per_hour, "in/hr")}</span><span className="checkpoint-weather">{text.snow}: {measurement(data.weather.snow_in_per_hour, "in/hr")}</span>{data.missing_weather.length > 0 && <span className="checkpoint-missing">{text.missing}: {data.missing_weather.join(", ")}</span>}</td>
    <td><span className={`risk-pill risk-${risk}`}><span aria-hidden="true">{({ low: "●", moderate: "◆", high: "▲", severe: "!", no_travel: "✕", unknown: "?" } as Record<string, string>)[risk] ?? "?"} </span>{riskName(risk)}</span></td>
  </tr>;
}

function RouteCard({ route, index, recommended, selected, onSelect, hour }: { route: Route; index: number; recommended: boolean; selected: boolean; onSelect: () => void; hour: number | null }) {
  const assessed = risks.reduce((total, risk) => total + (route.miles_by_risk[risk] ?? 0), 0);
  const geometryDistance = route.checkpoints.at(-1)?.distance_miles ?? 0;
  const unassessed = Math.max(0, geometryDistance - assessed);
  const portions = [...risks.map((risk) => ({ risk, miles: route.miles_by_risk[risk] ?? 0 })), { risk: "unknown", miles: unassessed }];
  return <article className={`route-card${selected ? " is-selected" : ""}`}>
    <div className="route-card-top"><div><h3>{text.route} {index + 1}</h3></div>{recommended ? <span className="badge">{text.recommended}</span> : <span className={`route-eligibility ${route.eligible ? "" : "is-ineligible"}`}>{route.eligible ? text.eligible : text.ineligible}</span>}</div>
    <button className="select-route" type="button" aria-pressed={selected} onClick={onSelect}>{selected ? text.selectedRoute : text.showRoute}</button>
    <div className="route-metrics"><div><small>{text.distance}</small><strong>{route.distance_miles.toFixed(1)} <span>{text.miles}</span></strong></div><div><small>{text.duration}</small><strong>{(route.duration_seconds / 3600).toFixed(1)} <span>{text.hours}</span></strong></div><div><small>{text.checkpoints}</small><strong>{route.checkpoints.length}</strong></div></div>
    <div className="exposure-header"><h4>{text.riskMiles}</h4><span>{text.arrivalRiskSummary}</span></div>
    <div className="risk-bar" aria-hidden="true">{portions.map(({ risk, miles }) => <span key={risk} className={`risk-bg-${risk}`} style={{ width: `${geometryDistance ? miles / geometryDistance * 100 : 0}%` }} />)}</div>
    <div className="risk-breakdown">{portions.map(({ risk, miles }) => <div key={risk}><span className={`risk-dot risk-bg-${risk}`} />{riskName(risk)} <strong>{miles.toFixed(1)} {text.miles}</strong></div>)}</div>
    {unassessed > 0.01 && <p className="missing-note">{text.unassessedExplanation}</p>}
    <details className="checkpoint-details" open={selected || undefined}><summary>{text.checkpoints} <span>{route.checkpoints.length} ↓</span></summary>{hour !== null && <p className="checkpoint-snapshot-note">{text.snapshotWeatherNote}</p>}<p className="checkpoint-scroll-hint">{text.checkpointScrollHint}</p><div className="checkpoint-table-wrap" role="region" tabIndex={0} aria-label={text.checkpointTableLabel}><table className="checkpoint-table"><caption className="sr-only">{text.checkpointTableLabel}</caption><thead><tr><th scope="col">{text.checkpointLocation}</th><th scope="col">{text.checkpointTime}</th><th scope="col">{text.weather}</th><th scope="col">{text.risk}</th></tr></thead><tbody>{route.checkpoints.map((point, pointIndex) => <CheckpointRow key={pointIndex} point={point} index={pointIndex} last={pointIndex === route.checkpoints.length - 1} hour={hour} />)}</tbody></table></div></details>
  </article>;
}

export function RouteResults({ plan, selectedRoute, onSelectRoute, forecastHour, onForecastHour }: { plan: TripPlan; selectedRoute: string | null; onSelectRoute: (id: string) => void; forecastHour: number | null; onForecastHour: (hour: number | null) => void }) {
  return <section className="results-card" aria-labelledby="results-heading">
    <div className="results-heading"><div><p className="section-kicker">{text.analysisLabel}</p><h2 id="results-heading">{text.results}</h2><p>{text.analysisDescription}</p></div><span className="result-count">{plan.routes.length} {text.routesLabel}</span></div>
    {plan.recommended_route_id === null && <p className="recommendation-warning">{text.noRecommendation}</p>}
    <div className="forecast-control"><strong>{text.forecastTimeline}</strong><p>{text.forecastDescription}</p><div className="forecast-modes"><button type="button" aria-pressed={forecastHour === null} onClick={() => onForecastHour(null)}>{text.arrivalWeather}</button><button type="button" aria-pressed={forecastHour !== null} onClick={() => onForecastHour(forecastHour ?? 0)}>{text.forecastSnapshot}</button></div><label htmlFor="forecast-hour">{text.forecastHour}: {forecastHour === null ? text.arrivalWeather : `+${forecastHour}h`}</label><input id="forecast-hour" type="range" min="0" max="48" step="1" value={forecastHour ?? 0} onChange={(event) => onForecastHour(Number(event.target.value))} /><div className="forecast-range"><span>0h</span><span>24h</span><span>48h</span></div>{forecastHour !== null && plan.forecast_start && <time>{new Date(Date.parse(plan.forecast_start) + forecastHour * 3600000).toLocaleString()}</time>}</div>
    <p className="segment-note">{text.segmentRiskNote}</p>
    <div className="route-grid">{plan.routes.map((route, index) => <RouteCard key={route.id} route={route} index={index} recommended={route.id === plan.recommended_route_id} selected={route.id === selectedRoute} onSelect={() => onSelectRoute(route.id)} hour={forecastHour} />)}</div>
    <details className="limitations"><summary>{text.limitations}</summary><ul>{plan.limitations.map((item) => <li key={item}>{item}</li>)}</ul></details>
  </section>;
}
