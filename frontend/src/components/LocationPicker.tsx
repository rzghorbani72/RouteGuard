import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Point, TripPlan } from "../api/plan";
import { showRoutes } from "./mapRoutes";
import { messages } from "../messages";

const text = messages.en;
const mapRisks = [
  { label: text.riskLabels.low, color: "#16835d" },
  { label: text.riskLabels.moderate, color: "#b07800" },
  { label: text.riskLabels.high, color: "#d85c00" },
  { label: text.riskLabels.severe, color: "#cf3030" },
  { label: text.riskLabels.no_travel, color: "#641c35" },
  { label: text.missingWeather, color: "#66757c" },
];
function parseRadarPath(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("radar" in value)) return null;
  const radar: unknown = value.radar;
  if (typeof radar !== "object" || radar === null || !("past" in radar) || !Array.isArray(radar.past)) return null;
  const frame: unknown = radar.past.at(-1);
  return typeof frame === "object" && frame !== null && "path" in frame && typeof frame.path === "string" && frame.path.startsWith("/v2/radar/") ? frame.path : null;
}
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

function LocationField({ target, value, onSelect, onClear, onLocate, locating, locationError }: { target: Target; value: Location | null; onSelect: (location: Location) => void; onClear: () => void; onLocate: () => void; locating: boolean; locationError: string }): ReactElement {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Location[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const resultList = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (open && activeIndex >= 0) resultList.current?.querySelector<HTMLElement>(`[data-option-index="${activeIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);
  useEffect(() => {
    if (value) {
      setResults([]);
      setError("");
      setLoading(false);
    }
  }, [value]);
  useEffect(() => {
    const name = query.trim();
    if (value || name.length === 0) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      setError("");
      const params = new URLSearchParams({ name, count: "5", language: "en", format: "json" });
      void fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error();
          const data: unknown = await response.json();
          const locations = parseLocations(data);
          if (!controller.signal.aborted) {
            setResults(locations);
            setActiveIndex(-1);
            setError(locations.length ? "" : name.length < 3 ? text.searchHint : text.searchEmpty);
          }
        })
        .catch(() => { if (!controller.signal.aborted) setError(text.searchError); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, value]);

  function selectLocation(location: Location): void {
    setQuery(location.label);
    setResults([]);
    setActiveIndex(-1);
    setError("");
    setLoading(false);
    setOpen(false);
    onSelect(location);
  }

  return <fieldset className={`location-field location-${target}`} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}><legend><span className="location-symbol" aria-hidden="true">{target === "origin" ? text.originMarker : text.destinationMarker}</span>{target === "origin" ? text.origin : text.destination}</legend>
    <label className="sr-only" htmlFor={`${target}-search`}>{target === "origin" ? text.origin : text.destination}: {text.searchLabel}</label>
    <div className="search-container">
      <div className="search-row"><input id={`${target}-search`} role="combobox" aria-autocomplete="list" aria-expanded={open && results.length > 0 && !value} aria-activedescendant={open && !value && activeIndex >= 0 && activeIndex < results.length ? `${target}-option-${activeIndex}` : undefined} value={value?.label ?? query} onFocus={() => { if (!value) setOpen(true); }} onChange={(event) => { setLoading(false); setResults([]); setActiveIndex(-1); setError(""); setOpen(true); setQuery(event.target.value); onClear(); }} onKeyDown={(event) => {
        if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !value && results.length) { event.preventDefault(); setOpen(true); setActiveIndex((current) => event.key === "ArrowDown" ? (current + 1) % results.length : current <= 0 ? results.length - 1 : current - 1); }
        if (event.key === "Enter" && open && results.length && !value) { event.preventDefault(); selectLocation(results[activeIndex >= 0 ? activeIndex : 0]); }
        if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); setActiveIndex(-1); }
      }} placeholder={text.searchLabel} maxLength={100} aria-describedby={`${target}-search-status`} aria-controls={open && results.length && !value ? `${target}-search-results` : undefined} autoComplete="off" />{value && <button className="clear-location" type="button" aria-label={`${text.clearLocation}: ${target === "origin" ? text.origin : text.destination}`} onClick={() => { setQuery(""); setResults([]); setActiveIndex(-1); setError(""); setLoading(false); setOpen(false); onClear(); document.getElementById(`${target}-search`)?.focus(); }}><span aria-hidden="true">×</span></button>}</div>
      <div id={`${target}-search-status`} role="status" className={`search-status${error && !loading ? " is-error" : ""}`}>{open && !value ? (loading ? text.searching : error) : ""}</div>
      {open && results.length > 0 && !value && <ul ref={resultList} id={`${target}-search-results`} role="listbox" className="location-results" aria-label={text.searchResults}>{results.map((location, index) => <li id={`${target}-option-${index}`} role="option" aria-selected={index === activeIndex} data-option-index={index} key={`${location.latitude}-${location.longitude}-${index}`} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActiveIndex(index)} onClick={() => selectLocation(location)}>{location.label}</li>)}</ul>}
    </div>
    <button className="current-location" type="button" onClick={onLocate} disabled={locating} aria-label={`${target === "origin" ? text.origin : text.destination}: ${text.currentLocation}`}><span aria-hidden="true">⌖</span> {locating ? text.locating : text.currentLocation}</button>
    {locationError && <div className="sidebar-alert location-error" role="alert"><span className="sidebar-alert-icon" aria-hidden="true">!</span><p>{locationError}</p></div>}
    <p className="sr-only" aria-live="polite">{value ? `${text.selectedLocation}: ${value.label}` : text.noLocation}</p>
  </fieldset>;
}

export function LocationPicker({ plan, selectedRoute, onSelectRoute, forecastHour, onLocationsChange, children, actions }: { plan: TripPlan | null; selectedRoute: string | null; onSelectRoute: (id: string) => void; forecastHour: number | null; onLocationsChange: () => void; children: ReactNode; actions: ReactNode }): ReactElement {
  const [origin, setOrigin] = useState<Location | null>(null);
  const [destination, setDestination] = useState<Location | null>(null);
  const [target, setTarget] = useState<Target>("origin");
  const [mapError, setMapError] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const targetRef = useRef<Target>(target);
  const planRef = useRef(plan);
  const fittedPlan = useRef<TripPlan | null>(null);
  const selectRouteRef = useRef(onSelectRoute);
  const changeRef = useRef(onLocationsChange);
  const locateSequence = useRef<Record<Target, number>>({ origin: 0, destination: 0 });
  const [locating, setLocating] = useState<Record<Target, boolean>>({ origin: false, destination: false });
  const [locationErrors, setLocationErrors] = useState<Record<Target, string>>({ origin: "", destination: "" });
  const invalidateRef = useRef<(target: Target) => void>(() => {});
  planRef.current = plan;
  selectRouteRef.current = onSelectRoute;
  changeRef.current = onLocationsChange;
  const markers = useRef<maplibregl.Marker[]>([]);
  targetRef.current = target;

  function invalidateLocation(targetName: Target): void {
    locateSequence.current[targetName] += 1;
    setLocating((current) => ({ ...current, [targetName]: false }));
    setLocationErrors((current) => ({ ...current, [targetName]: "" }));
  }
  invalidateRef.current = invalidateLocation;

  useEffect(() => () => {
    locateSequence.current.origin += 1;
    locateSequence.current.destination += 1;
  }, []);

  function locate(targetName: Target): void {
    invalidateLocation(targetName);
    if (!navigator.geolocation) {
      setLocationErrors((current) => ({ ...current, [targetName]: text.locationUnsupported }));
      return;
    }
    const sequence = locateSequence.current[targetName];
    setLocating((current) => ({ ...current, [targetName]: true }));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (sequence !== locateSequence.current[targetName]) return;
        setLocating((current) => ({ ...current, [targetName]: false }));
        const location = { latitude: coords.latitude, longitude: coords.longitude, label: text.currentLocationSelected };
        onLocationsChange();
        (targetName === "origin" ? setOrigin : setDestination)(location);
        mapRef.current?.flyTo({ center: [location.longitude, location.latitude], zoom: 12 });
      },
      (error) => {
        if (sequence !== locateSequence.current[targetName]) return;
        setLocating((current) => ({ ...current, [targetName]: false }));
        const message = error.code === 1 ? text.locationDenied : error.code === 3 ? text.locationTimedOut : text.locationUnavailable;
        setLocationErrors((current) => ({ ...current, [targetName]: message }));
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 },
    );
  }

  useEffect(() => {
    if (!container.current) return;
    const reverseTimers: Partial<Record<Target, ReturnType<typeof setTimeout>>> = {};
    const requests: Partial<Record<Target, AbortController>> = {};
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({ container: container.current, style: "https://tiles.openfreemap.org/styles/liberty", center: [-98.5, 39.8], zoom: 3 });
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
    void fetch("https://api.rainviewer.com/public/weather-maps.json")
      .then(async (response) => {
        if (!response.ok) return;
        const path = parseRadarPath(await response.json());
        if (!path || disposed || !map.isStyleLoaded()) return;
        map.addSource("weather-radar", {
          type: "raster",
          tiles: [`https://tilecache.rainviewer.com${path}/256/{z}/{x}/{y}/2/1_1.png`],
          tileSize: 256,
          attribution: 'Weather radar © <a href="https://www.rainviewer.com/" target="_blank" rel="noreferrer">RainViewer</a>',
        });
        const firstRouteLayer = map.getStyle().layers?.find((layer) => layer.id.startsWith("result-route-"))?.id;
        map.addLayer({ id: "weather-radar", type: "raster", source: "weather-radar", paint: { "raster-opacity": 0.58 } }, firstRouteLayer);
      })
      .catch(() => undefined);
    map.on("click", ({ lngLat, point: screenPoint }) => {
      if (planRef.current) {
        const layers = planRef.current.routes.flatMap((_, index) => [`result-checkpoints-${index}`, `result-route-${index}`]).filter((id) => map.getLayer(id));
        if (layers.length) {
          const feature = map.queryRenderedFeatures([[screenPoint.x - 8, screenPoint.y - 8], [screenPoint.x + 8, screenPoint.y + 8]], { layers })[0];
          if (feature) {
            const match = /^result-(?:checkpoints|route)-(\d+)$/.exec(feature.layer.id);
            const route = match ? planRef.current.routes[Number(match[1])] : undefined;
            if (route) selectRouteRef.current(route.id);
            if (typeof feature.properties.description === "string") new maplibregl.Popup().setLngLat(lngLat).setText(feature.properties.description).addTo(map);
          }
        }
        return;
      }
      changeRef.current();
      const place = visiblePlace(map, screenPoint);
      const latitude = lngLat.lat;
      const longitude = ((lngLat.lng + 180) % 360 + 360) % 360 - 180;
      const point = place ?? { latitude, longitude, label: `${text.mapSelection}: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}` };
      const selectedTarget = targetRef.current;
      invalidateRef.current(selectedTarget);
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
    const draw = () => {
      cleanup = showRoutes(map, plan, selectedRoute, forecastHour, fittedPlan.current !== plan);
      fittedPlan.current = plan;
    };
    if (map.isStyleLoaded()) draw();
    else map.once("load", draw);
    return () => { map.off("load", draw); cleanup?.(); };
  }, [plan, selectedRoute, forecastHour]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markers.current.forEach((marker) => marker.remove());
    markers.current = [];
    for (const [location, symbol, label] of [[origin, text.originMarker, text.origin], [destination, text.destinationMarker, text.destination]] as const) {
      if (location) {
        const element = document.createElement("div");
        element.className = "map-location-marker";
        element.textContent = symbol;
        element.setAttribute("role", "img");
        element.setAttribute("aria-label", label);
        markers.current.push(new maplibregl.Marker({ element, anchor: "bottom" }).setLngLat([location.longitude, location.latitude]).addTo(map));
      }
    }
  }, [origin, destination]);

  return <>
    <div className="trip-input-grid">
    <div className="trip-input-panel route-input-panel">
      <p className="form-kicker panel-kicker">{text.routeSection}</p>
      <div className="coordinate-grid">
      <LocationField target="origin" value={origin} locating={locating.origin} locationError={locationErrors.origin} onLocate={() => locate("origin")} onClear={() => { invalidateLocation("origin"); onLocationsChange(); setOrigin(null); setTarget("origin"); }} onSelect={(location) => { invalidateLocation("origin"); onLocationsChange(); setOrigin(location); mapRef.current?.flyTo({ center: [location.longitude, location.latitude], zoom: 8 }); }} />
      <LocationField target="destination" value={destination} locating={locating.destination} locationError={locationErrors.destination} onLocate={() => locate("destination")} onClear={() => { invalidateLocation("destination"); onLocationsChange(); setDestination(null); setTarget("destination"); }} onSelect={(location) => { invalidateLocation("destination"); onLocationsChange(); setDestination(location); mapRef.current?.flyTo({ center: [location.longitude, location.latitude], zoom: 8 }); }} />
      </div>
    </div>
    <div className="trip-input-panel details-input-panel">{children}</div>
    </div>
    <input type="hidden" name="originLatitude" value={origin?.latitude ?? ""} />
    <input type="hidden" name="originLabel" value={origin?.label ?? ""} />
    <input type="hidden" name="originLongitude" value={origin?.longitude ?? ""} />
    <input type="hidden" name="destinationLatitude" value={destination?.latitude ?? ""} />
    <input type="hidden" name="destinationLabel" value={destination?.label ?? ""} />
    <input type="hidden" name="destinationLongitude" value={destination?.longitude ?? ""} />
    {actions}
    <div className="map-heading"><div><p className="form-kicker">{text.mapSection}</p><p>{text.mapHint}</p></div><div className="map-target"><button type="button" aria-pressed={target === "origin"} onClick={() => { onLocationsChange(); setTarget("origin"); }}>{text.pickOrigin}</button><button type="button" aria-pressed={target === "destination"} onClick={() => { onLocationsChange(); setTarget("destination"); }}>{text.pickDestination}</button></div></div>
    {mapError && <div className="sidebar-alert map-error" role="alert"><span className="sidebar-alert-icon" aria-hidden="true">!</span><p>{text.pickerMapError}</p></div>}
    <div className="route-map" ref={container} aria-label={text.pickerMapLabel} />
    {plan && <div className="map-risk-legend" aria-label={text.mapRiskLegend}><strong>{text.mapRiskLegend}</strong>{mapRisks.map(({ label, color }, index) => <span key={label}><i style={{ color }} aria-hidden="true">{["●", "◆", "▲", "!", "✕", "?"][index]}</i>{label}</span>)}</div>}
    <div className="map-caption"><span>{plan ? text.mapHelp : text.pickHelp}</span><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">{text.geocodingAttribution} ↗</a></div>
  </>;
}
