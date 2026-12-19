import * as maplibregl from "maplibre-gl";
import type { Location } from "../api/locations";
import type { TripPlan } from "../api/plan";
import { latestRadar } from "../api/radar";

export function findNearestVisiblePlace(
  map: maplibregl.Map,
  point: maplibregl.Point,
): Location | null {
  const layers =
    map
      .getStyle()
      ?.layers.filter(
        (layer) =>
          layer.type === "symbol" &&
          "source-layer" in layer &&
          layer["source-layer"] === "place",
      )
      .map((layer) => layer.id) ?? [];
  if (!layers.length) return null;
  const features = map.queryRenderedFeatures(
    [
      [point.x - 24, point.y - 24],
      [point.x + 24, point.y + 24],
    ],
    { layers },
  );
  let closest: { location: Location; distance: number } | null = null;
  for (const feature of features) {
    if (feature.geometry.type !== "Point") continue;
    const [longitude, latitude] = feature.geometry.coordinates;
    const label: unknown =
      feature.properties.name_en ?? feature.properties.name;
    if (
      typeof label !== "string" ||
      !label.trim() ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude)
    )
      continue;
    const projected = map.project([longitude, latitude]);
    const distance = Math.hypot(projected.x - point.x, projected.y - point.y);
    if (!closest || distance < closest.distance)
      closest = {
        location: { latitude, longitude, label: label.trim() },
        distance,
      };
  }
  return closest?.location ?? null;
}

export function addWeatherRadar(
  map: maplibregl.Map,
  isDisposed: () => boolean,
): void {
  void latestRadar()
    .then((path) => {
      if (isDisposed() || map.getSource("weather-radar")) return;
      map.addSource("weather-radar", {
        type: "raster",
        tiles: [
          `https://tilecache.rainviewer.com${path}/256/{z}/{x}/{y}/2/1_1.png`,
        ],
        tileSize: 256,
        maxzoom: 7,
        attribution:
          'Weather radar © <a href="https://www.rainviewer.com/" target="_blank" rel="noreferrer">RainViewer</a>',
      });
      const firstRouteLayer = map
        .getStyle()
        .layers?.find((layer) => layer.id.startsWith("result-route-"))?.id;
      map.addLayer(
        {
          id: "weather-radar",
          type: "raster",
          source: "weather-radar",
          paint: { "raster-opacity": 0.58 },
        },
        firstRouteLayer,
      );
    })
    .catch(() => undefined);
}

export function selectRouteAtMapPoint(
  map: maplibregl.Map,
  plan: TripPlan,
  screenPoint: maplibregl.Point,
  lngLat: maplibregl.LngLat,
  onSelectRoute: (routeId: string) => void,
): void {
  const layers = plan.routes
    .flatMap((_, index) => [
      `result-checkpoints-${index}`,
      `result-route-${index}`,
    ])
    .filter((id) => map.getLayer(id));
  if (layers.length) {
    const feature = map.queryRenderedFeatures(
      [
        [screenPoint.x - 8, screenPoint.y - 8],
        [screenPoint.x + 8, screenPoint.y + 8],
      ],
      { layers },
    )[0];
    if (feature) {
      const match = /^result-(?:checkpoints|route)-(\d+)$/.exec(
        feature.layer.id,
      );
      const route = match ? plan.routes[Number(match[1])] : undefined;
      if (route) onSelectRoute(route.id);
      if (typeof feature.properties.description === "string")
        new maplibregl.Popup()
          .setLngLat(lngLat)
          .setText(feature.properties.description)
          .addTo(map);
    }
  }
}
