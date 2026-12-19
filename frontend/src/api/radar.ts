import { createRequestCache, RateLimitedError } from "./requestCache";
import { queryKeys } from "./queryKeys";

const cachedRadar = createRequestCache<string>(5 * 60_000, 1);

function parseRadarPath(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("radar" in value))
    return null;
  const radar: unknown = value.radar;
  if (
    typeof radar !== "object" ||
    radar === null ||
    !("past" in radar) ||
    !Array.isArray(radar.past)
  )
    return null;
  const frame: unknown = radar.past.at(-1);
  return typeof frame === "object" &&
    frame !== null &&
    "path" in frame &&
    typeof frame.path === "string" &&
    frame.path.startsWith("/v2/radar/")
    ? frame.path
    : null;
}

export function latestRadar(): Promise<string> {
  return cachedRadar(queryKeys.radar, async (signal) => {
    const response = await fetch(
      "https://api.rainviewer.com/public/weather-maps.json",
      { signal },
    );
    if (response.status === 429)
      throw new RateLimitedError(
        "Radar service rate limited",
        response.headers.get("Retry-After"),
      );
    if (!response.ok) throw new Error("Radar unavailable");
    const path = parseRadarPath(await response.json());
    if (!path) throw new Error("Radar unavailable");
    return path;
  });
}
