import { useEffect, useRef, useState, type ReactElement } from "react";
import type { Point } from "../api/plan";
import { createRequestCache } from "../api/requestCache";
import { messages } from "../messages";

const text = messages.en;
export type Target = "origin" | "destination";
export type Location = Point & { label: string };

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


const cachedSearch = createRequestCache<Location[]>(10 * 60_000, 100);
let searchCooldownUntil = 0;

function searchLocations(name: string): Promise<Location[]> {
  return cachedSearch(name.toLowerCase(), async () => {
    if (Date.now() < searchCooldownUntil) throw new Error(text.searchRateLimited);
    const params = new URLSearchParams({ name, count: "5", language: "en", format: "json" });
    const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`);
    if (response.status === 429) {
      searchCooldownUntil = Date.now() + 60_000;
      throw new Error(text.searchRateLimited);
    }
    if (!response.ok) throw new Error(text.searchError);
    return parseLocations(await response.json());
  });
}

export function LocationField({ target, value, onSelect, onClear, onLocate, locating, locationError }: { target: Target; value: Location | null; onSelect: (location: Location) => void; onClear: () => void; onLocate: () => void; locating: boolean; locationError: string }): ReactElement {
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
    if (value || !name) return;
    if (name.length < 2) { setError(text.searchShort); return; }
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setError("");
      void searchLocations(name)
        .then((locations) => {
          if (active) {
            setResults(locations);
            setActiveIndex(-1);
            setError(locations.length ? "" : name.length < 3 ? text.searchHint : text.searchEmpty);
          }
        })
        .catch((reason: unknown) => { if (active) setError(reason instanceof Error && reason.message === text.searchRateLimited ? reason.message : text.searchError); })
        .finally(() => { if (active) setLoading(false); });
    }, 400);
    return () => { clearTimeout(timer); active = false; };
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
      <div className="search-row"><input id={`${target}-search`} role="combobox" aria-autocomplete="list" aria-expanded={open && results.length > 0 && !value} aria-activedescendant={open && !value && activeIndex >= 0 && activeIndex < results.length ? `${target}-option-${activeIndex}` : undefined} value={value?.label ?? query} onFocus={() => { if (!value) setOpen(true); }} onChange={(event) => { setLoading(false); setResults([]); setActiveIndex(-1); setError(""); setOpen(true); setQuery(event.target.value); if (value || locating || locationError) onClear(); }} onKeyDown={(event) => {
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

