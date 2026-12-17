import { useEffect, useRef, useState, type ReactElement } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { TripPlan } from "../api/plan";
import { messages } from "../messages";

const text = messages.en;
const colors = ["#126baf", "#913cc1", "#bc5d0e"];

export function RouteMap({ plan }: { plan: TripPlan }): ReactElement {
  const container = useRef<HTMLDivElement>(null);
  const [mapError, setMapError] = useState(false);

  useEffect(() => {
    if (!container.current || plan.routes.length === 0) return;
    setMapError(false);
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: container.current,
        style: "https://tiles.openfreemap.org/styles/positron",
        center: plan.routes[0].geometry.coordinates[0],
        zoom: 4,
      });
    } catch {
      setMapError(true);
      return;
    }
    let disposed = false;
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    map.on("error", (event) => {
      if (!disposed && !map.isStyleLoaded() && event.error) setMapError(true);
    });
    map.on("load", () => {
      if (disposed) return;
      setMapError(false);
      const bounds = new maplibregl.LngLatBounds();
      plan.routes.forEach((route, index) => {
        const color = colors[index % colors.length];
        route.geometry.coordinates.forEach((point) => bounds.extend(point));
        const source = `route-${index}`;
        map.addSource(source, { type: "geojson", data: { type: "Feature", properties: {}, geometry: route.geometry } });
        map.addLayer({ id: source, type: "line", source, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": color, "line-width": route.id === plan.recommended_route_id ? 6 : 4, "line-opacity": 0.85 } });
        const checkpoints = `checkpoints-${index}`;
        map.addSource(checkpoints, { type: "geojson", data: {
          type: "FeatureCollection",
          features: route.checkpoints.map((point) => ({
            type: "Feature", geometry: { type: "Point", coordinates: [point.longitude, point.latitude] },
            properties: { risk: point.missing_weather.length ? "unknown" : point.risk ?? "unknown", description: `${text.route} ${index + 1} · ${text.eta}: ${new Date(point.eta).toLocaleString()} · ${text.risk}: ${point.missing_weather.length ? text.unknown : point.risk ?? text.unknown}` },
          })),
        } });
        map.addLayer({ id: checkpoints, type: "circle", source: checkpoints, paint: {
          "circle-radius": 5, "circle-stroke-width": 2, "circle-stroke-color": "#ffffff",
          "circle-color": ["match", ["get", "risk"], "low", "#16835d", "moderate", "#d8a319", "high", "#ed7e22", "severe", "#cf3030", "no_travel", "#641c35", "#66757c"],
        } });
        map.on("click", checkpoints, (event) => {
          const feature = event.features?.[0];
          if (feature?.geometry.type === "Point" && typeof feature.properties.description === "string") {
            new maplibregl.Popup().setLngLat(event.lngLat).setText(feature.properties.description).addTo(map);
          }
        });
      });
      if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 48, maxZoom: 12, duration: 0 });
    });
    return () => { disposed = true; map.remove(); };
  }, [plan]);

  return <section className="route-map-section" aria-labelledby="map-heading">
    <h2 id="map-heading">{text.mapHeading}</h2>
    <p>{text.mapHelp}</p>
    <div className="map-legend">{plan.routes.map((route, index) => <span key={route.id}><i style={{ backgroundColor: colors[index % colors.length] }} aria-hidden="true" />{text.route} {index + 1}{route.id === plan.recommended_route_id ? ` · ${text.recommended}` : ""}</span>)}</div>
    <p>{text.mapRiskLegend}</p>
    {mapError && <p role="alert">{text.mapError}</p>}
    <div ref={container} className="route-map" aria-label={text.mapLabel} />
  </section>;
}
