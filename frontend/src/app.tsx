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
        <div className="hero-instrument" aria-hidden="true">
          <div className="instrument-top"><span>{text.heroRoute}</span><span>↗</span></div>
          <svg className="instrument-art" viewBox="0 0 310 120" fill="none"><path d="M4 96C52 96 53 24 110 24s57 68 111 68c38 0 48-47 85-47" stroke="currentColor" strokeOpacity=".23" strokeWidth="1" strokeDasharray="4 6"/><path d="M4 96C52 96 53 24 110 24s57 68 111 68c38 0 48-47 85-47" stroke="currentColor" strokeWidth="2.5" strokeDasharray="170 600"/><circle cx="110" cy="24" r="6" fill="currentColor"/><circle cx="221" cy="92" r="6" fill="currentColor"/><circle cx="306" cy="45" r="5" fill="currentColor"/></svg>
          <div className="instrument-bottom"><span>{text.heroWeather}</span><span>01 — 03</span></div>
        </div>
      </div>
      <section className="planner-card" aria-labelledby="trip-heading">
        <div className="section-heading"><div><p className="section-kicker">{text.plannerLabel}</p><h2 id="trip-heading">{text.tripDetails}</h2><p>{text.plannerDescription}</p></div><span className="section-index" aria-hidden="true">01 — 03</span></div>
        <div className="route-notice"><span aria-hidden="true">ⓘ</span><p>{text.truckRouteNotice}</p></div>
        <form onSubmit={submit}>
          <p className="form-kicker">{text.routeSection}</p>
          <LocationPicker plan={result} onLocationsChange={() => setResult(null)} />
          <div className="trip-details-heading"><p className="form-kicker details-kicker">{text.detailsSection}</p><p>{text.detailsHint}</p></div>
          <div className="fields">
            <label>{text.departure}<input name="departure" type="datetime-local" required /></label>
            <label>{text.weight}<input name="weight" type="number" min="0" step="any" required /></label>
            <label>{text.interval}<select name="interval" defaultValue="25"><option value="10">10 {text.miles}</option><option value="25">25 {text.miles}</option><option value="50">50 {text.miles}</option></select></label>
          </div>
          <div className="form-footer"><p>{text.privacyNote}</p><button className="primary-button" type="submit" disabled={loading}>{loading ? text.loading : text.submit} <span aria-hidden="true">↗</span></button></div>
        </form>
        {error && <p role="alert" className="error">{error}</p>}
      </section>
      {result && <RouteResults plan={result} />}
    </main>
  );
}
