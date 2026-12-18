import type { Checkpoint, Route, TripPlan } from "../api/plan";
import { messages } from "../messages";
import { weatherSymbols, type WeatherSymbol } from "./weatherSymbols";

const text = messages.en;
const risks = ["low", "moderate", "high", "severe", "no_travel"] as const;
const markerLegend: { icon: WeatherSymbol; label: string }[] = [
  { icon: "visibility", label: text.markerVisibility }, { icon: "fog", label: text.markerFog },
  { icon: "rain", label: text.markerRain }, { icon: "snow", label: text.markerSnow },
  { icon: "wind", label: text.markerWind }, { icon: "none", label: text.markerNone },
  { icon: "cold", label: text.markerCold },
  { icon: "unknown", label: text.markerUnknown },
];

function MarkerLegend() {
  return <div className="weather-symbols"><strong>{text.weatherMarkerLegend}</strong><ul>{markerLegend.map(({ icon, label }) => <li key={icon}><span className="weather-symbol-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{weatherSymbols[icon].map((path) => <path key={path} d={path} />)}</svg></span><span>{label}</span></li>)}</ul><p>{text.markerColorNote}</p></div>;
}

function riskName(risk: string): string {
  const labels: Record<string, string> = text.riskLabels;
  return labels[risk] ?? text.unknown;
}

function measurement(value: number | null, unit: string): string {
  return value === null ? text.unknown : `${value.toFixed(2)} ${unit}`;
}

function CheckpointRow({ point, index, last, hour }: { point: Checkpoint; index: number; last: boolean; hour: number | null }) {
  const data = hour === null ? point : point.forecast[hour];
  const risk = data.missing_weather.length && (!data.risk || data.risk === "low") ? "unknown" : data.risk ?? "unknown";
  return <li className={`timeline-checkpoint timeline-risk-${risk}`}>
    <span className={`timeline-marker risk-bg-${risk}`} aria-hidden="true">{({ low: "●", moderate: "◆", high: "▲", severe: "!", no_travel: "×", unknown: "?" } as Record<string, string>)[risk] ?? "?"}</span>
    <div className="timeline-heading"><strong>{index === 0 ? text.checkpointStart : last ? text.checkpointEnd : `${text.checkpointNumber} ${index + 1}`}</strong><span className={`risk-pill risk-${risk}`}>{data.missing_weather.length && risk !== "unknown" ? `${text.observedRisk}: ` : ""}{riskName(risk)}</span></div>
    <div className="timeline-meta"><span>{point.distance_miles.toFixed(1)} {text.miles}</span><span>{text.eta}: <time dateTime={point.eta}>{new Date(point.eta).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time></span></div>
    <div className="timeline-weather"><span>{text.wind}: <strong>{measurement(data.weather.wind_mph, "mph")}</strong></span><span>{text.rain}: <strong>{measurement(data.weather.rain_in_per_hour, "in/hr")}</strong></span><span>{text.snow}: <strong>{measurement(data.weather.snow_in_per_hour, "in/hr")}</strong></span></div>
    <div className="timeline-visibility">{text.visibility}: {data.weather.visibility_m === null ? text.unknown : `${(data.weather.visibility_m / 1609.344).toFixed(1)} ${text.miles}`}</div>
    <div className="timeline-visibility">{text.temperature}: {data.weather.temperature_c === null ? text.unknown : `${data.weather.temperature_c.toFixed(1)} °C`}</div>
    {data.weather.temperature_c !== null && data.weather.temperature_c <= 0 && <p className="fog-warning">{text.freezingAirWarning}</p>}
    {data.weather.visibility_m !== null && data.weather.visibility_m <= 402.336 && <p className="fog-warning">{text.lowVisibilityForecast}</p>}
    {(data.weather.weather_code === 45 || data.weather.weather_code === 48) && <p className="fog-warning">{text.fogForecast}</p>}
    {data.missing_weather.length > 0 && <p className="checkpoint-missing">{text.incompleteRisk}. {text.missing}: {data.missing_weather.join(", ")}</p>}
  </li>;
}

function RouteCard({ route, index, recommended, selected, onSelect, hour }: { route: Route; index: number; recommended: boolean; selected: boolean; onSelect: () => void; hour: number | null }) {
  const assessed = risks.reduce((total, risk) => total + (route.miles_by_risk[risk] ?? 0), 0);
  const geometryDistance = route.checkpoints.at(-1)?.distance_miles ?? 0;
  const unassessed = Math.max(0, geometryDistance - assessed);
  const portions = [...risks.map((risk) => ({ risk, miles: route.miles_by_risk[risk] ?? 0 })), { risk: "unknown", miles: unassessed }];
  const values = route.checkpoints.map((point) => hour === null ? point : point.forecast[hour]);
  const highest = [...risks].reverse().find((risk) => values.some((value) => value.risk === risk && (!value.missing_weather.length || risk !== "low")));
  const missing = values.some((value) => value.missing_weather.length > 0);
  const fog = values.some((value) => value.weather.weather_code === 45 || value.weather.weather_code === 48);
  const lowVisibility = values.some((value) => value.weather.visibility_m !== null && value.weather.visibility_m <= 402.336);
  const visibilityMissing = values.some((value) => value.weather.visibility_m === null);
  const freezing = values.some((value) => value.weather.temperature_c !== null && value.weather.temperature_c <= 0);
  const temperatureMissing = values.some((value) => value.weather.temperature_c === null);
  const origin = route.checkpoints[0], destination = route.checkpoints.at(-1);
  const start = origin && `${origin.latitude},${origin.longitude}`;
  const end = destination && `${destination.latitude},${destination.longitude}`;
  const google = new URLSearchParams({ api: "1", origin: start ?? "", destination: end ?? "", travelmode: "driving" });
  const apple = new URLSearchParams({ source: start ?? "", destination: end ?? "", mode: "driving" });
  const waze = new URLSearchParams({ ll: end ?? "", navigate: "yes", utm_source: "routeguard" });
  return <article className={`route-card${selected ? " is-selected" : ""}`}>
    <div className="route-card-top"><div><h3>{text.route} {index + 1}</h3></div>{recommended ? <span className="badge">{text.recommended}</span> : <span className={`route-eligibility ${route.eligible ? "" : "is-ineligible"}`}>{route.eligible ? text.eligible : text.ineligible}</span>}</div>
    <button className="select-route" type="button" aria-pressed={selected} onClick={onSelect}>{selected ? text.selectedRoute : text.showRoute}</button>
    {selected && <div className="route-weather-summary"><strong>{text.checkpointHighestRisk}: <span className={`risk-pill risk-${highest ?? "unknown"}`}>{riskName(highest ?? "unknown")}</span></strong>{missing && <p>{text.checkpointRiskUnavailable}</p>}{freezing && <p className="fog-warning">{text.freezingAirWarning}</p>}{temperatureMissing && <p>{text.temperatureUnavailable}</p>}{lowVisibility && <p className="fog-warning">{text.lowVisibilityForecast}</p>}{fog && <p className="fog-warning">{text.fogForecast}</p>}{visibilityMissing && <p>{text.visibilityUnavailable}</p>}<MarkerLegend /></div>}
    <div className="route-metrics"><div><small>{text.distance}</small><strong>{route.distance_miles.toFixed(1)} <span>{text.miles}</span></strong></div><div><small>{text.duration}</small><strong>{(route.duration_seconds / 3600).toFixed(1)} <span>{text.hours}</span></strong></div><div><small>{text.checkpoints}</small><strong>{route.checkpoints.length}</strong></div></div>
    <div className="exposure-header"><h4>{text.riskMiles}</h4><span>{text.arrivalRiskSummary}</span></div>
    <div className="risk-bar" aria-hidden="true">{portions.map(({ risk, miles }) => <span key={risk} className={`risk-bg-${risk}`} style={{ width: `${geometryDistance ? miles / geometryDistance * 100 : 0}%` }} />)}</div>
    <div className="risk-breakdown">{portions.map(({ risk, miles }) => <div key={risk}><span className={`risk-dot risk-bg-${risk}`} />{riskName(risk)} <strong>{miles.toFixed(1)} {text.miles}</strong></div>)}</div>
    {unassessed > 0.01 && <p className="missing-note">{text.unassessedExplanation}</p>}
    {selected && start && end && <div className="navigation-apps"><strong>{text.openNavigation}</strong><div><a href={`https://www.google.com/maps/dir/?${google}`} target="_blank" rel="noopener noreferrer">Google Maps</a><a href={`https://maps.apple.com/directions?${apple}`} target="_blank" rel="noopener noreferrer">Apple Maps</a><a href={`https://waze.com/ul?${waze}`} target="_blank" rel="noopener noreferrer">Waze</a></div><p>{text.navigationNote}</p></div>}
    <details className="checkpoint-details" open={selected || undefined}><summary>{text.checkpoints} <span>{route.checkpoints.length} ↓</span></summary>{hour !== null && <p className="checkpoint-snapshot-note">{text.snapshotWeatherNote}</p>}<ol className="checkpoint-timeline" aria-label={text.checkpointTableLabel}>{route.checkpoints.map((point, pointIndex) => <CheckpointRow key={pointIndex} point={point} index={pointIndex} last={pointIndex === route.checkpoints.length - 1} hour={hour} />)}</ol></details>
  </article>;
}

export function RouteResults({ plan, selectedRoute, onSelectRoute, forecastHour, onForecastHour }: { plan: TripPlan; selectedRoute: string | null; onSelectRoute: (id: string) => void; forecastHour: number | null; onForecastHour: (hour: number | null) => void }) {
  return <section className="results-card" aria-labelledby="results-heading">
    <div className="results-heading"><div><p className="section-kicker">{text.analysisLabel}</p><h2 id="results-heading">{text.results}</h2><p>{text.analysisDescription}</p></div><span className="result-count">{plan.routes.length} {text.routesLabel}</span></div>
    {plan.recommended_route_id === null && <p className="recommendation-warning">{text.noRecommendation}</p>}
    <div className="forecast-control"><strong>{text.forecastTimeline}</strong><p>{text.forecastDescription}</p><div className="forecast-modes"><button type="button" aria-pressed={forecastHour === null} onClick={() => onForecastHour(null)}>{text.arrivalWeather}</button><button type="button" aria-pressed={forecastHour !== null} onClick={() => onForecastHour(forecastHour ?? 0)}>{text.forecastSnapshot}</button></div><label htmlFor="forecast-hour">{text.forecastHour}: {forecastHour === null ? text.arrivalWeather : `+${forecastHour}h`}</label><input id="forecast-hour" type="range" min="0" max="48" step="1" value={forecastHour ?? 0} onChange={(event) => onForecastHour(Number(event.target.value))} /><div className="forecast-range"><span>0h</span><span>24h</span><span>48h</span></div>{forecastHour !== null && plan.forecast_start && <time>{new Date(Date.parse(plan.forecast_start) + forecastHour * 3600000).toLocaleString()}</time>}</div>
    <p className="segment-note">{text.segmentRiskNote} {text.riskScope}</p>
    <div className="route-grid">{plan.routes.map((route, index) => <RouteCard key={route.id} route={route} index={index} recommended={route.id === plan.recommended_route_id} selected={route.id === selectedRoute} onSelect={() => onSelectRoute(route.id)} hour={forecastHour} />)}</div>
    <details className="limitations"><summary>{text.limitations}</summary><ul>{plan.limitations.map((item) => <li key={item}>{item}</li>)}</ul></details>
  </section>;
}
