import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { planTrip, type TripPlan } from "./api/plan";
import { messages } from "./messages";
import { RouteMap } from "./components/RouteMap";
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
    <main>
      <header><h1>{text.appName}</h1><p>{text.description}</p></header>
      <section aria-labelledby="trip-heading">
        <h2 id="trip-heading">{text.tripDetails}</h2><p>{text.coordinateHelp}</p>
        <form onSubmit={submit}>
          <div className="coordinate-grid">
            {([ ["origin", text.origin], ["destination", text.destination] ] as const).map(([name, label]) => (
              <fieldset key={name}><legend>{label}</legend>
                <label>{text.latitude}<input name={`${name}Latitude`} type="number" step="any" min="-90" max="90" required /></label>
                <label>{text.longitude}<input name={`${name}Longitude`} type="number" step="any" min="-180" max="180" required /></label>
              </fieldset>
            ))}
          </div>
          <div className="fields">
            <label>{text.departure}<input name="departure" type="datetime-local" required /></label>
            <label>{text.weight}<input name="weight" type="number" min="0" step="any" required /></label>
            <label>{text.interval}<select name="interval" defaultValue="25"><option value="10">10 {text.miles}</option><option value="25">25 {text.miles}</option><option value="50">50 {text.miles}</option></select></label>
          </div>
          <button type="submit" disabled={loading}>{loading ? text.loading : text.submit}</button>
        </form>
        {error && <p role="alert" className="error">{error}</p>}
      </section>
      {result && <><RouteMap plan={result} /><section aria-labelledby="results-heading">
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
