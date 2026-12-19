import type { Route } from "../api/plan";

import {
  checkpointWeather,
  displayRisk,
  hasFog,
  hasFreezingAir,
  hasLowVisibility,
  riskLevels,
} from "./checkpointWeather";

export function createRouteViewModel(route: Route, hour: number | null) {
  const assessedMiles = riskLevels.reduce(
    (total, risk) => total + (route.miles_by_risk[risk] ?? 0),
    0,
  );
  const routeMiles = route.checkpoints.at(-1)?.distance_miles ?? 0;
  const unassessedMiles = Math.max(0, routeMiles - assessedMiles);
  const riskPortions = [
    ...riskLevels.map((risk) => ({
      risk,
      miles: route.miles_by_risk[risk] ?? 0,
    })),
    { risk: "unknown", miles: unassessedMiles },
  ];
  const conditions = route.checkpoints.map((point) =>
    checkpointWeather(point, hour),
  );
  const highestRisk = [...riskLevels]
    .reverse()
    .find((risk) =>
      conditions.some((condition) => displayRisk(condition) === risk),
    );
  const hasMissingWeather = conditions.some(
    (condition) => condition.missing_weather.length > 0,
  );
  const fogPresent = conditions.some(({ weather }) => hasFog(weather));
  const lowVisibilityPresent = conditions.some(({ weather }) =>
    hasLowVisibility(weather),
  );
  const visibilityMissing = conditions.some(
    ({ weather }) => weather.visibility_m === null,
  );
  const freezingAirPresent = conditions.some(({ weather }) =>
    hasFreezingAir(weather),
  );
  const temperatureMissing = conditions.some(
    ({ weather }) => weather.temperature_c === null,
  );

  const origin = route.checkpoints[0];
  const destination = route.checkpoints.at(-1);
  const navigation =
    origin && destination
      ? {
          google: new URLSearchParams({
            api: "1",
            origin: `${origin.latitude},${origin.longitude}`,
            destination: `${destination.latitude},${destination.longitude}`,
            travelmode: "driving",
          }),
          apple: new URLSearchParams({
            source: `${origin.latitude},${origin.longitude}`,
            destination: `${destination.latitude},${destination.longitude}`,
            mode: "driving",
          }),
          waze: new URLSearchParams({
            ll: `${destination.latitude},${destination.longitude}`,
            navigate: "yes",
            utm_source: "routeguard",
          }),
        }
      : null;

  return {
    routeMiles,
    unassessedMiles,
    riskPortions,
    highestRisk,
    hasMissingWeather,
    hasFog: fogPresent,
    hasLowVisibility: lowVisibilityPresent,
    visibilityMissing,
    hasFreezingAir: freezingAirPresent,
    temperatureMissing,
    navigation,
  };
}
