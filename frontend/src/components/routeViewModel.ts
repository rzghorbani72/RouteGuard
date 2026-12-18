import type { Route } from "../api/plan";

const risks = ["low", "moderate", "high", "severe", "no_travel"] as const;

export function createRouteViewModel(route: Route, hour: number | null) {
  const assessedMiles = risks.reduce(
    (total, risk) => total + (route.miles_by_risk[risk] ?? 0),
    0,
  );
  const routeMiles = route.checkpoints.at(-1)?.distance_miles ?? 0;
  const unassessedMiles = Math.max(0, routeMiles - assessedMiles);
  const riskPortions = [
    ...risks.map((risk) => ({ risk, miles: route.miles_by_risk[risk] ?? 0 })),
    { risk: "unknown", miles: unassessedMiles },
  ];
  const conditions = route.checkpoints.map((point) =>
    hour === null ? point : point.forecast[hour],
  );
  const highestRisk = [...risks]
    .reverse()
    .find((risk) =>
      conditions.some(
        (condition) =>
          condition.risk === risk &&
          (!condition.missing_weather.length || risk !== "low"),
      ),
    );
  const hasMissingWeather = conditions.some(
    (condition) => condition.missing_weather.length > 0,
  );
  const hasFog = conditions.some(
    ({ weather }) => weather.weather_code === 45 || weather.weather_code === 48,
  );
  const hasLowVisibility = conditions.some(
    ({ weather }) =>
      weather.visibility_m !== null && weather.visibility_m <= 402.336,
  );
  const visibilityMissing = conditions.some(
    ({ weather }) => weather.visibility_m === null,
  );
  const hasFreezingAir = conditions.some(
    ({ weather }) =>
      weather.temperature_c !== null && weather.temperature_c <= 0,
  );
  const temperatureMissing = conditions.some(
    ({ weather }) => weather.temperature_c === null,
  );

  const origin = route.checkpoints[0];
  const destination = route.checkpoints.at(-1);
  const navigation = origin && destination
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
    hasFog,
    hasLowVisibility,
    visibilityMissing,
    hasFreezingAir,
    temperatureMissing,
    navigation,
  };
}
