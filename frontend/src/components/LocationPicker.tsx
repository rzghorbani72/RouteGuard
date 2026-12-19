import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { TripPlan } from "../api/plan";
import { reverseGeocode } from "../api/locations";
import {
  addWeatherRadar,
  findNearestVisiblePlace,
  selectRouteAtMapPoint,
} from "./mapInteractions";
import { mountRouteOverlay } from "./mapRoutes";
import { messages } from "../messages";
import type { Location, LocationTarget } from "../api/locations";
import { LocationPickerView } from "./LocationPickerView";
import { useDeviceLocation } from "../hooks/useDeviceLocation";

const text = messages.en;
export function LocationPicker({
  plan,
  selectedRouteId,
  onSelectRoute,
  forecastHour,
  onLocationsChange,
  children,
  actions,
}: {
  plan: TripPlan | null;
  selectedRouteId: string | null;
  onSelectRoute: (id: string) => void;
  forecastHour: number | null;
  onLocationsChange: () => void;
  children: ReactNode;
  actions: ReactNode;
}): ReactElement {
  const [origin, setOrigin] = useState<Location | null>(null);
  const [destination, setDestination] = useState<Location | null>(null);
  const [target, setTarget] = useState<LocationTarget>("origin");
  const [mapError, setMapError] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapReady = useRef(false);
  const routeOverlay = useRef<ReturnType<typeof mountRouteOverlay> | null>(
    null,
  );
  const displayRef = useRef({ selectedRouteId, forecastHour });
  displayRef.current = { selectedRouteId, forecastHour };
  const targetRef = useRef<LocationTarget>(target);
  const planRef = useRef(plan);
  const fittedPlan = useRef<TripPlan | null>(null);
  const selectRouteRef = useRef(onSelectRoute);
  const locationsChangedRef = useRef(onLocationsChange);
  planRef.current = plan;
  selectRouteRef.current = onSelectRoute;
  locationsChangedRef.current = onLocationsChange;
  const markers = useRef<maplibregl.Marker[]>([]);
  targetRef.current = target;

  const deviceLocation = useDeviceLocation((targetName, location) => {
    onLocationsChange();
    (targetName === "origin" ? setOrigin : setDestination)(location);
    mapRef.current?.flyTo({
      center: [location.longitude, location.latitude],
      zoom: 12,
    });
  });

  useEffect(() => {
    if (!container.current) return;
    const reverseTimers: Partial<
      Record<LocationTarget, ReturnType<typeof setTimeout>>
    > = {};
    const requests: Partial<Record<LocationTarget, AbortController>> = {};
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: container.current,
        style: "https://tiles.openfreemap.org/styles/bright",
        center: [-98.5, 39.8],
        zoom: 3,
      });
    } catch {
      setMapError(true);
      return;
    }
    mapRef.current = map;
    mapReady.current = false;
    let disposed = false;
    setMapError(false);
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    map.on("error", (event) => {
      if (!disposed && !map.isStyleLoaded() && event.error) setMapError(true);
    });
    map.once("load", () => {
      if (disposed) return;
      mapReady.current = true;
      setMapError(false);
      addWeatherRadar(map, () => disposed);
    });
    map.on("click", ({ lngLat, point: screenPoint }) => {
      if (planRef.current) {
        selectRouteAtMapPoint(
          map,
          planRef.current,
          screenPoint,
          lngLat,
          selectRouteRef.current,
        );
        return;
      }
      locationsChangedRef.current();
      const place = findNearestVisiblePlace(map, screenPoint);
      const latitude = lngLat.lat;
      const longitude = ((((lngLat.lng + 180) % 360) + 360) % 360) - 180;
      const point = place ?? {
        latitude,
        longitude,
        label: `${text.mapSelection}: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
      };
      const selectedTarget = targetRef.current;
      deviceLocation.invalidateLocation(selectedTarget);
      const setLocation =
        selectedTarget === "origin" ? setOrigin : setDestination;
      setLocation(point);
      if (selectedTarget === "origin") setTarget("destination");
      clearTimeout(reverseTimers[selectedTarget]);
      requests[selectedTarget]?.abort();
      if (place) return;
      reverseTimers[selectedTarget] = setTimeout(() => {
        const controller = new AbortController();
        requests[selectedTarget] = controller;
        void reverseGeocode({ latitude, longitude })
          .then((name) => {
            if (controller.signal.aborted || !name) return;
            const label = `${text.near} ${name}`;
            setLocation((current) =>
              current === point ? { ...point, label } : current,
            );
          })
          .catch(() => {
            /* Keep the selected coordinates if lookup is unavailable. */
          });
      }, 400);
    });
    return () => {
      disposed = true;
      Object.values(reverseTimers).forEach(clearTimeout);
      Object.values(requests).forEach((request) => request.abort());
      routeOverlay.current?.dispose();
      routeOverlay.current = null;
      markers.current.forEach((marker) => marker.remove());
      markers.current = [];
      mapReady.current = false;
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !plan) return;
    const draw = () => {
      const { selectedRouteId, forecastHour } = displayRef.current;
      routeOverlay.current = mountRouteOverlay(
        map,
        plan,
        selectedRouteId,
        forecastHour,
        fittedPlan.current !== plan,
      );
      fittedPlan.current = plan;
    };
    if (mapReady.current) draw();
    else map.once("load", draw);
    return () => {
      map.off("load", draw);
      routeOverlay.current?.dispose();
      routeOverlay.current = null;
    };
  }, [plan]);

  useEffect(() => {
    routeOverlay.current?.update(selectedRouteId, forecastHour);
  }, [selectedRouteId, forecastHour]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markers.current.forEach((marker) => marker.remove());
    markers.current = [];
    for (const [location, symbol, label] of [
      [origin, text.originMarker, text.origin],
      [destination, text.destinationMarker, text.destination],
    ] as const) {
      if (location) {
        const element = document.createElement("div");
        element.className = "map-location-marker";
        element.textContent = symbol;
        element.setAttribute("role", "img");
        element.setAttribute("aria-label", label);
        markers.current.push(
          new maplibregl.Marker({ element, anchor: "bottom" })
            .setLngLat([location.longitude, location.latitude])
            .addTo(map),
        );
      }
    }
  }, [origin, destination]);

  function selectLocation(
    targetName: LocationTarget,
    location: Location,
  ): void {
    deviceLocation.invalidateLocation(targetName);
    onLocationsChange();
    (targetName === "origin" ? setOrigin : setDestination)(location);
    mapRef.current?.flyTo({
      center: [location.longitude, location.latitude],
      zoom: 8,
    });
  }

  function clearLocation(targetName: LocationTarget): void {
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
      onLocate={deviceLocation.locateDevice}
      onClear={clearLocation}
      onSelect={selectLocation}
      onTargetChange={(nextTarget) => {
        onLocationsChange();
        setTarget(nextTarget);
      }}
    />
  );
}
