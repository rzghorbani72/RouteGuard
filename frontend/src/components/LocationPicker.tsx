import { useEffect, useRef, useState, type ReactElement } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Point, TripPlan } from "../api/plan";
import { routeColors, showRoutes } from "./mapRoutes";
import { messages } from "../messages";

const text = messages.en;
const mapRisks = [
  { label: text.riskLabels.low, color: "#16835d" },
  { label: text.riskLabels.moderate, color: "#d8a319" },
  { label: text.riskLabels.high, color: "#ed7e22" },
  { label: text.riskLabels.severe, color: "#cf3030" },
  { label: text.riskLabels.no_travel, color: "#641c35" },
  { label: text.missingWeather, color: "#66757c" },
];
type Target = "origin" | "destination";
type Location = Point & { label: string };

function visiblePlace(map: maplibregl.Map, point: maplibregl.Point): Location | null {
  const layers = map.getStyle()?.layers.filter((layer) => layer.type === "symbol" && "source-layer" in layer && layer["source-layer"] === "place").map((layer) => layer.id) ?? [];
  if (!layers.length) return null;
  const features = map.queryRenderedFeatures([[point.x - 24, point.y - 24], [point.x + 24, point.y + 24]], { layers });
  let closest: { location: Location; distance: number } | null = null;
  for (const feature of features) {
    if (feature.geometry.type !== "Point") continue;
    const [longitude, latitude] = feature.geometry.coordinates;
    const label: unknown = feature.properties.name_en ?? feature.properties.name;
    if (typeof label !== "string" || !label.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    const projected = map.project([longitude, latitude]);
    const distance = Math.hypot(projected.x - point.x, projected.y - point.y);
    if (!closest || distance < closest.distance) closest = { location: { latitude, longitude, label: label.trim() }, distance };
  }
  return closest?.location ?? null;
}

function parseLocations(value: unknown): Location[] {
  if (typeof value !== "object" || value === null || !("results" in value)) return [];
  const results: unknown = value.results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null || !("name" in item) || !("latitude" in item) || !("longitude" in item)) return [];
    if (typeof item.name !== "string" || typeof item.latitude !== "number" || !Number.isFinite(item.latitude) || item.latitude < -90 || item.latitude > 90 || typeof item.longitude !== "number" || !Number.isFinite(item.longitude) || item.longitude < -180 || item.longitude > 180) return [];
    const region = "admin1" in item && typeof item.admin1 === "string" ? item.admin1 : "";
    const country = "country" in item && typeof item.country === "string" ? item.country : "";
    return [{ latitude: item.latitude, longitude: item.longitude, label: [item.name, region, country].filter(Boolean).join(", ") }];
  });
}

function LocationField({ target, value, onSelect, onClear }: { target: Target; value: Location | null; onSelect: (location: Location) => void; onClear: () => void }): ReactElement {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Location[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (value) {
      request.current?.abort();
      setLoading(false);
      setResults([]);
      setError("");
    }
  }, [value]);

  async function search(): Promise<void> {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const name = (value?.label ?? query).trim();
    setResults([]);
    if (name.length < 2) { setError(text.searchShort); setLoading(false); return; }
    setError(""); setLoading(true);
    try {
      const params = new URLSearchParams({ name, count: "5", language: "en", format: "json" });
      const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { signal: controller.signal });
      if (!response.ok) throw new Error();
      const data: unknown = await response.json();
      const locations = parseLocations(data);
      if (!controller.signal.aborted) { setResults(locations); if (!locations.length) setError(text.searchEmpty); }
    } catch {
      if (!controller.signal.aborted) setError(text.searchError);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return <fieldset className={`location-field location-${target}`}><legend><span className="location-dot" aria-hidden="true" />{target === "origin" ? text.origin : text.destination}</legend>
    <label className="sr-only" htmlFor={`${target}-search`}>{text.searchLabel}</label>
    <div className="search-row"><input id={`${target}-search`} value={value?.label ?? query} onChange={(event) => { request.current?.abort(); setLoading(false); setResults([]); setError(""); setQuery(event.target.value); if (value) onClear(); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void search(); } }} placeholder={text.searchLabel} maxLength={100} />
      <button type="button" onClick={search} disabled={loading}>{loading ? text.searching : text.search}</button></div>
    {error && <p role="status">{error}</p>}
    {results.length > 0 && <ul className="location-results">{results.map((location, index) => <li key={`${location.latitude}-${location.longitude}-${index}`}><button type="button" onClick={() => { onSelect(location); setResults([]); setQuery(location.label); }}>{location.label}</button></li>)}</ul>}
    <p className="location-status" aria-live="polite">{value ? `${text.selectedLocation}: ${value.label} (${value.latitude.toFixed(5)}, ${value.longitude.toFixed(5)})` : text.noLocation}</p>
  </fieldset>;
}

export function LocationPicker({ plan, onLocationsChange }: { plan: TripPlan | null; onLocationsChange: () => void }): ReactElement {
  const [origin, setOrigin] = useState<Location | null>(null);
  const [destination, setDestination] = useState<Location | null>(null);
  const [target, setTarget] = useState<Target>("origin");
  const [mapError, setMapError] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const targetRef = useRef<Target>(target);
  const planRef = useRef(plan);
  const changeRef = useRef(onLocationsChange);
  planRef.current = plan;
  changeRef.current = onLocationsChange;
  const markers = useRef<maplibregl.Marker[]>([]);
  targetRef.current = target;

  useEffect(() => {
    if (!container.current) return;
    const reverseTimers: Partial<Record<Target, ReturnType<typeof setTimeout>>> = {};
    const requests: Partial<Record<Target, AbortController>> = {};
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({ container: container.current, style: "https://tiles.openfreemap.org/styles/positron", center: [-98.5, 39.8], zoom: 3 });
    } catch {
      setMapError(true);
      return;
    }
    mapRef.current = map;
    let disposed = false;
    setMapError(false);
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    map.on("error", (event) => { if (!disposed && !map.isStyleLoaded() && event.error) setMapError(true); });
    map.on("load", () => { if (!disposed) setMapError(false); });
    map.on("click", ({ lngLat, point: screenPoint }) => {
      if (planRef.current) {
        const layers = planRef.current.routes.map((_, index) => `result-checkpoints-${index}`).filter((id) => map.getLayer(id));
        if (layers.length) {
          const feature = map.queryRenderedFeatures(screenPoint, { layers })[0];
          if (feature && typeof feature.properties.description === "string") new maplibregl.Popup().setLngLat(lngLat).setText(feature.properties.description).addTo(map);
        }
        return;
      }
      changeRef.current();
      const place = visiblePlace(map, screenPoint);
      const latitude = lngLat.lat;
      const longitude = ((lngLat.lng + 180) % 360 + 360) % 360 - 180;
      const point = place ?? { latitude, longitude, label: `${text.mapSelection}: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}` };
      const selectedTarget = targetRef.current;
      const setLocation = selectedTarget === "origin" ? setOrigin : setDestination;
      setLocation(point);
      if (selectedTarget === "origin") setTarget("destination");
      clearTimeout(reverseTimers[selectedTarget]);
      requests[selectedTarget]?.abort();
      if (place) return;
      reverseTimers[selectedTarget] = setTimeout(() => {
        const controller = new AbortController();
        requests[selectedTarget] = controller;
        const params = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude) });
        void fetch(`/api/routing/reverse-geocode/?${params}`, { signal: controller.signal })
          .then(async (response) => {
            if (!response.ok) return;
            const data: unknown = await response.json();
            if (typeof data !== "object" || data === null || !("name" in data) || typeof data.name !== "string" || !data.name.trim()) return;
            const label = `${text.near} ${data.name.trim()}`;
            setLocation((current) => current === point ? { ...point, label } : current);
          })
          .catch(() => { /* Keep the selected coordinates if lookup is unavailable. */ });
      }, 400);
    });
    return () => { disposed = true; Object.values(reverseTimers).forEach(clearTimeout); Object.values(requests).forEach((request) => request.abort()); markers.current.forEach((marker) => marker.remove()); markers.current = []; mapRef.current = null; map.remove(); };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !plan) return;
    let cleanup: (() => void) | undefined;
    const draw = () => { cleanup = showRoutes(map, plan); };
    if (map.isStyleLoaded()) draw();
    else map.once("load", draw);
    return () => { map.off("load", draw); cleanup?.(); };
  }, [plan]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markers.current.forEach((marker) => marker.remove());
    markers.current = [];
    for (const [location, color] of [[origin, "#126baf"], [destination, "#bc5d0e"]] as const) {
      if (location) markers.current.push(new maplibregl.Marker({ color }).setLngLat([location.longitude, location.latitude]).addTo(map));
    }
  }, [origin, destination]);

  return <>
    <div className="coordinate-grid">
      <LocationField target="origin" value={origin} onClear={() => { onLocationsChange(); setOrigin(null); }} onSelect={(location) => { onLocationsChange(); setOrigin(location); mapRef.current?.flyTo({ center: [location.longitude, location.latitude], zoom: 8 }); }} />
      <LocationField target="destination" value={destination} onClear={() => { onLocationsChange(); setDestination(null); }} onSelect={(location) => { onLocationsChange(); setDestination(location); mapRef.current?.flyTo({ center: [location.longitude, location.latitude], zoom: 8 }); }} />
    </div>
    <input type="hidden" name="originLatitude" value={origin?.latitude ?? ""} />
    <input type="hidden" name="originLongitude" value={origin?.longitude ?? ""} />
    <input type="hidden" name="destinationLatitude" value={destination?.latitude ?? ""} />
    <input type="hidden" name="destinationLongitude" value={destination?.longitude ?? ""} />
    <div className="map-heading"><div><p className="form-kicker">{text.mapSection}</p><p>{text.mapHint}</p></div><div className="map-target"><button type="button" aria-pressed={target === "origin"} onClick={() => { onLocationsChange(); setTarget("origin"); }}>{text.pickOrigin}</button><button type="button" aria-pressed={target === "destination"} onClick={() => { onLocationsChange(); setTarget("destination"); }}>{text.pickDestination}</button></div></div>
    {mapError && <p role="alert">{text.pickerMapError}</p>}
    <div className="route-map" ref={container} aria-label={text.pickerMapLabel} />
    {plan && <div className="map-legend result-map-legend">{plan.routes.map((route, index) => <span key={route.id}><i style={{ backgroundColor: routeColors[index % routeColors.length] }} aria-hidden="true" />{text.route} {index + 1}{route.id === plan.recommended_route_id ? ` · ${text.recommended}` : ""}</span>)}</div>}
    {plan && <div className="map-risk-legend" aria-label={text.mapRiskLegend}><strong>{text.mapRiskLegend}</strong>{mapRisks.map(({ label, color }) => <span key={label}><i style={{ backgroundColor: color }} aria-hidden="true" />{label}</span>)}</div>}
    <div className="map-caption"><span>{plan ? text.mapHelp : text.pickHelp}</span><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">{text.geocodingAttribution} ↗</a></div>
  </>;
}
