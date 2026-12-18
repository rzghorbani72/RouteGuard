import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { TripPlan } from "../api/plan";
import { createRequestCache } from "../api/requestCache";
import { showRoutes } from "./mapRoutes";
import { messages } from "../messages";
import { type Location, type Target } from "./LocationField";
import { LocationPickerView } from "./LocationPickerView";
import { useDeviceLocation } from "../hooks/useDeviceLocation";

const text = messages.en;
const cachedRadar = createRequestCache<string>(5 * 60_000, 1);
const cachedReverseGeocode = createRequestCache<string | null>(10 * 60_000, 100);
function parseRadarPath(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("radar" in value)) return null;
  const radar: unknown = value.radar;
  if (typeof radar !== "object" || radar === null || !("past" in radar) || !Array.isArray(radar.past)) return null;
  const frame: unknown = radar.past.at(-1);
  return typeof frame === "object" && frame !== null && "path" in frame && typeof frame.path === "string" && frame.path.startsWith("/v2/radar/") ? frame.path : null;
}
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

export function LocationPicker({ plan, selectedRoute, onSelectRoute, forecastHour, onLocationsChange, children, actions }: { plan: TripPlan | null; selectedRoute: string | null; onSelectRoute: (id: string) => void; forecastHour: number | null; onLocationsChange: () => void; children: ReactNode; actions: ReactNode }): ReactElement {
  const [origin, setOrigin] = useState<Location | null>(null);
  const [destination, setDestination] = useState<Location | null>(null);
  const [target, setTarget] = useState<Target>("origin");
  const [mapError, setMapError] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapReady = useRef(false);
  const routeOverlay = useRef<ReturnType<typeof showRoutes> | null>(null);
  const displayRef = useRef({ selectedRoute, forecastHour });
  displayRef.current = { selectedRoute, forecastHour };
  const targetRef = useRef<Target>(target);
  const planRef = useRef(plan);
  const fittedPlan = useRef<TripPlan | null>(null);
  const selectRouteRef = useRef(onSelectRoute);
  const changeRef = useRef(onLocationsChange);
  planRef.current = plan;
  selectRouteRef.current = onSelectRoute;
  changeRef.current = onLocationsChange;
  const markers = useRef<maplibregl.Marker[]>([]);
  targetRef.current = target;

  const deviceLocation = useDeviceLocation((targetName, location) => {
    onLocationsChange();
    (targetName === "origin" ? setOrigin : setDestination)(location);
    mapRef.current?.flyTo({ center: [location.longitude, location.latitude], zoom: 12 });
  });

  useEffect(() => {
    if (!container.current) return;
    const reverseTimers: Partial<Record<Target, ReturnType<typeof setTimeout>>> = {};
    const requests: Partial<Record<Target, AbortController>> = {};
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({ container: container.current, style: "https://tiles.openfreemap.org/styles/bright", center: [-98.5, 39.8], zoom: 3 });
    } catch {
      setMapError(true);
      return;
    }
    mapRef.current = map;
    mapReady.current = false;
    let disposed = false;
    setMapError(false);
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    map.on("error", (event) => { if (!disposed && !map.isStyleLoaded() && event.error) setMapError(true); });
    map.once("load", () => {
      if (disposed) return;
      mapReady.current = true;
      setMapError(false);
      void cachedRadar("latest", async () => {
        const response = await fetch("https://api.rainviewer.com/public/weather-maps.json");
        if (!response.ok) throw new Error("Radar unavailable");
        const path = parseRadarPath(await response.json());
        if (!path) throw new Error("Radar unavailable");
        return path;
      }).then((path) => {
        if (disposed || map.getSource("weather-radar")) return;
        map.addSource("weather-radar", {
          type: "raster",
          tiles: [`https://tilecache.rainviewer.com${path}/256/{z}/{x}/{y}/2/1_1.png`],
          tileSize: 256,
          maxzoom: 7,
          attribution: 'Weather radar © <a href="https://www.rainviewer.com/" target="_blank" rel="noreferrer">RainViewer</a>',
        });
        const firstRouteLayer = map.getStyle().layers?.find((layer) => layer.id.startsWith("result-route-"))?.id;
        map.addLayer({ id: "weather-radar", type: "raster", source: "weather-radar", paint: { "raster-opacity": 0.58 } }, firstRouteLayer);
      })
        .catch(() => undefined);
    });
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
      deviceLocation.invalidateLocation(selectedTarget);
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
        void cachedReverseGeocode(params.toString(), async () => {
            const response = await fetch(`/api/routing/reverse-geocode/?${params}`);
            if (!response.ok) throw new Error("Place lookup unavailable");
            const data: unknown = await response.json();
            if (typeof data !== "object" || data === null || !("name" in data) || typeof data.name !== "string" || !data.name.trim()) return null;
            return data.name.trim();
          }).then((name) => {
            if (controller.signal.aborted || !name) return;
            const label = `${text.near} ${name}`;
            setLocation((current) => current === point ? { ...point, label } : current);
          })
          .catch(() => { /* Keep the selected coordinates if lookup is unavailable. */ });
      }, 400);
    });
    return () => { disposed = true; Object.values(reverseTimers).forEach(clearTimeout); Object.values(requests).forEach((request) => request.abort()); routeOverlay.current?.dispose(); routeOverlay.current = null; markers.current.forEach((marker) => marker.remove()); markers.current = []; mapReady.current = false; mapRef.current = null; map.remove(); };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !plan) return;
    const draw = () => {
      const { selectedRoute, forecastHour } = displayRef.current;
      routeOverlay.current = showRoutes(map, plan, selectedRoute, forecastHour, fittedPlan.current !== plan);
      fittedPlan.current = plan;
    };
    if (mapReady.current) draw();
    else map.once("load", draw);
    return () => { map.off("load", draw); routeOverlay.current?.dispose(); routeOverlay.current = null; };
  }, [plan]);

  useEffect(() => {
    routeOverlay.current?.update(selectedRoute, forecastHour);
  }, [selectedRoute, forecastHour]);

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

  function selectLocation(targetName: Target, location: Location): void {
    deviceLocation.invalidateLocation(targetName);
    onLocationsChange();
    (targetName === "origin" ? setOrigin : setDestination)(location);
    mapRef.current?.flyTo({ center: [location.longitude, location.latitude], zoom: 8 });
  }

  function clearLocation(targetName: Target): void {
    deviceLocation.invalidateLocation(targetName);
    onLocationsChange();
    (targetName === "origin" ? setOrigin : setDestination)(null);
    setTarget("origin");
  }

  return (
    <LocationPickerView
      origin={origin}
      destination={destination}
      target={target}
      plan={plan}
      mapError={mapError}
      container={container}
      children={children}
      actions={actions}
      locating={deviceLocation.locating}
      locationErrors={deviceLocation.locationErrors}
      onLocate={deviceLocation.locate}
      onClear={clearLocation}
      onSelect={selectLocation}
      onTargetChange={(nextTarget) => {
        onLocationsChange();
        setTarget(nextTarget);
      }}
    />
  );
}
