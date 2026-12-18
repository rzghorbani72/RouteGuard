import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { planTrip, type TripPlan } from "./api/plan";
import { messages } from "./messages";
import { RouteResults } from "./components/RouteResults";
import { LocationPicker } from "./components/LocationPicker";
import "./style.css";

const text = messages.en;

export function App(): ReactElement {
  const [result, setResult] = useState<TripPlan | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [tripLabels, setTripLabels] = useState({ origin: "", destination: "" });
  const [selectedRoute, setSelectedRoute] = useState<string | null>(null);
  const [forecastHour, setForecastHour] = useState<number | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => {
    if (loading) cancelButton.current?.focus();
    else if (previousFocus.current) { previousFocus.current.focus(); previousFocus.current = null; }
  }, [loading]);

  function cancelPlanning(): void {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setLoading(false);
  }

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
    setSelectedRoute(null);
    setForecastHour(null);
    setTripLabels({ origin: String(data.get("originLabel") ?? ""), destination: String(data.get("destinationLabel") ?? "") });
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
      if (!controller.signal.aborted) {
        setSelectedRoute(plan.recommended_route_id ?? plan.routes[0]?.id ?? null);
        setResult(plan);
      }
    } catch (reason: unknown) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : text.unavailable);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return (
    <><main className="app-shell" inert={loading} aria-busy={loading}>
      <header className="site-header">
        <a className="brand" href="/" aria-label={text.appName}>
          <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><path d="M16 3 27 7v8c0 7-4.5 11.5-11 14C9.5 26.5 5 22 5 15V7l11-4Z" stroke="currentColor" strokeWidth="1.7"/><path d="m10.5 19 3.5-7 3 5 2-3 3 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
          <span className="brand-copy"><strong>{text.appName}</strong><small>{text.brandTagline}</small></span>
        </a>
        <span className="header-note"><span aria-hidden="true">✳</span> {text.brandTagline}</span>
      </header>
      <section className="planner-card" aria-labelledby="trip-heading">
        <div className="section-heading"><div><h1 id="trip-heading">{text.directions}</h1><p>{text.plannerDescription}</p></div></div>
        <div className="route-notice"><span aria-hidden="true">ⓘ</span><p>{text.truckRouteNotice}</p></div>
        <form onSubmit={submit}>
          <LocationPicker plan={result} selectedRoute={selectedRoute} onSelectRoute={setSelectedRoute} forecastHour={forecastHour} onLocationsChange={() => setResult(null)} actions={<><div className="form-footer"><p>{text.privacyNote}</p><button className="primary-button" type="submit" disabled={loading}>{loading ? text.loading : text.submit} <span aria-hidden="true">↗</span></button></div>{error && <p role="alert" className="error">{error}</p>}</>}>
          <div className="trip-details-heading"><p className="form-kicker panel-kicker">{text.detailsSection}</p><p>{text.detailsHint}</p></div>
          <div className="fields">
            <label>{text.departure}<input name="departure" type="datetime-local" required /><small>{text.browserTimeZone}: {Intl.DateTimeFormat().resolvedOptions().timeZone || text.unknownTimeZone}</small></label>
            <label>{text.weight}<input name="weight" type="number" min="0" step="any" required /></label>
            <label>{text.interval}<select name="interval" defaultValue="25"><option value="10">10 {text.miles}</option><option value="25">25 {text.miles}</option><option value="50">50 {text.miles}</option></select></label>
          </div>
          </LocationPicker>
        </form>
      </section>
      {result && <RouteResults plan={result} selectedRoute={selectedRoute} onSelectRoute={setSelectedRoute} forecastHour={forecastHour} onForecastHour={setForecastHour} />}
    </main>
    {loading && <div className="planning-screen" role="dialog" aria-modal="true" aria-labelledby="planning-title" onKeyDown={(event) => { if (event.key === "Escape") cancelPlanning(); }}>
      <div className="planning-content">
        <p id="planning-title" className="planning-title">{text.planningTitle}</p>
        <p className="planning-trip">{tripLabels.origin} <span aria-hidden="true">→</span> {tripLabels.destination}</p>
        <div className="planning-road" aria-hidden="true"><span className="planning-road-start" /><span className="planning-road-end" /><span className="planning-truck"><svg viewBox="0 0 48 30" fill="none"><path d="M3 5h26v17H3zM29 11h8l7 7v4H29z" fill="white"/><path d="M32 13h4l4 4h-8z" fill="#8eb2ff"/><circle cx="11" cy="23" r="4" fill="#173a96" stroke="white" strokeWidth="2"/><circle cx="37" cy="23" r="4" fill="#173a96" stroke="white" strokeWidth="2"/></svg></span></div>
        <p className="planning-status" role="status">{text.planningStatus}</p>
        <p className="planning-explanation">{text.planningExplanation}</p>
        <button ref={cancelButton} className="planning-cancel" type="button" onClick={cancelPlanning}>{text.cancelPlanning}</button>
      </div>
    </div>}</>
  );
}
