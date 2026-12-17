import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { planTrip, type TripPlan } from "./api/plan";
import { messages } from "./messages";
import { RouteMap } from "./components/RouteMap";
import { LocationPicker } from "./components/LocationPicker";
import "./style.css";

const text = messages.en;

function measurement(value: number | null, unit: string): string {
  return value === null ? text.unknown : `${value.toFixed(2)} ${unit}`;
}

export function App(): ReactElement {
  const [result, setResult] = useState<TripPlan | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => () => activeRequest.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (["originLatitude", "originLongitude", "destinationLatitude", "destinationLongitude"].some((name) => data.get(name) === "")) {
      setError(text.selectBoth);
      return;
    }
    const value = (name: string): number => Number(data.get(name));
    const controller = new AbortController();
    activeRequest.current?.abort();
    activeRequest.current = controller;
    setError("");
    setResult(null);
    setLoading(true);
    try {
      const departure = new Date(String(data.get("departure")));
      const plan = await planTrip({
        origin: { latitude: value("originLatitude"), longitude: value("originLongitude") },
        destination: { latitude: value("destinationLatitude"), longitude: value("destinationLongitude") },
        departure_at: departure.toISOString(),
        load_weight_lb: value("weight"),
        sample_interval_miles: value("interval"),
      }, controller.signal);
      if (!controller.signal.aborted) setResult(plan);
    } catch (reason: unknown) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : text.unavailable);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return (
    <main className="app-shell">
      <header className="site-header">
        <a className="brand" href="/" aria-label={text.appName}>
          <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><path d="M16 3 27 7v8c0 7-4.5 11.5-11 14C9.5 26.5 5 22 5 15V7l11-4Z" stroke="currentColor" strokeWidth="1.7"/><path d="m10.5 19 3.5-7 3 5 2-3 3 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
          <span className="brand-copy"><strong>{text.appName}</strong><small>{text.brandTagline}</small></span>
        </a>
        <span className="header-note"><span aria-hidden="true">✳</span> {text.brandTagline}</span>
      </header>
      <div className="hero">
        <div><p className="eyebrow"><span aria-hidden="true">✳</span> {text.eyebrow}</p><h1>{text.heroTitle}</h1><p className="hero-description">{text.heroDescription}</p></div>
        <div className="hero-art" aria-hidden="true"><span className="hero-art-sun"/><span className="hero-art-line hero-art-line-one"/><span className="hero-art-line hero-art-line-two"/><span className="hero-art-line hero-art-line-three"/><span className="hero-art-dot"/></div>
      </div>
      <section className="planner-card" aria-labelledby="trip-heading">
        <div className="section-heading"><div><p className="section-kicker">{text.plannerLabel}</p><h2 id="trip-heading">{text.tripDetails}</h2><p>{text.plannerDescription}</p></div><span className="section-index" aria-hidden="true">01 — 03</span></div>
        <form onSubmit={submit}>
          <p className="form-kicker">{text.routeSection}</p>
          <LocationPicker />
          <p className="form-kicker details-kicker">{text.detailsSection}</p>
          <div className="fields">
            <label>{text.departure}<input name="departure" type="datetime-local" required /></label>
            <label>{text.weight}<input name="weight" type="number" min="0" step="any" required /></label>
            <label>{text.interval}<select name="interval" defaultValue="25"><option value="10">10 {text.miles}</option><option value="25">25 {text.miles}</option><option value="50">50 {text.miles}</option></select></label>
          </div>
          <div className="form-footer"><p>{text.privacyNote}</p><button className="primary-button" type="submit" disabled={loading}>{loading ? text.loading : text.submit} <span aria-hidden="true">↗</span></button></div>
        </form>
        {error && <p role="alert" className="error">{error}</p>}
      </section>
      {result && <><RouteMap plan={result} /><section className="results-card" aria-labelledby="results-heading">
        <h2 id="results-heading">{text.results}</h2>
        {result.recommended_route_id === null && <p>{text.noRecommendation}</p>}
        <div className="route-grid">{result.routes.map((route, index) => <article key={route.id}>
          <h3>{text.route} {index + 1} {route.id === result.recommended_route_id && <span className="badge">{text.recommended}</span>}</h3>
          <p>{route.eligible ? text.eligible : text.ineligible}</p>
          <p>{text.distance}: {route.distance_miles.toFixed(1)} {text.miles} · {text.duration}: {(route.duration_seconds / 3600).toFixed(1)} {text.hours}</p>
          <h4>{text.riskMiles}</h4><ul>{Object.entries(route.miles_by_risk).map(([risk, miles]) => <li key={risk}>{risk.replaceAll("_", " ")}: {miles.toFixed(1)} {text.miles}</li>)}</ul>
          <details><summary>{text.checkpoints} ({route.checkpoints.length})</summary>
            <ol>{route.checkpoints.map((point, i) => <li key={i}>
              <p>{point.distance_miles.toFixed(1)} {text.miles} · {text.eta}: {new Date(point.eta).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {text.risk}: {point.risk?.replaceAll("_", " ") ?? text.unknown}</p>
              <p>{text.weather}: {text.wind} {measurement(point.weather.wind_mph, "mph")}, {text.rain} {measurement(point.weather.rain_in_per_hour, "in/hr")}, {text.snow} {measurement(point.weather.snow_in_per_hour, "in/hr")}</p>
              {point.missing_weather.length > 0 && <p>{text.missing}: {point.missing_weather.join(", ")}</p>}
            </li>)}</ol>
          </details>
        </article>)}</div>
        <h3>{text.limitations}</h3><ul>{result.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
      </section></>}
    </main>
  );
}
