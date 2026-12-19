# RouteGuard

Weather-aware truck routing and route risk assessment with React and Django.

RouteGuard uses one repository for both applications. Django is a modular monolith. The `config` package holds project settings and the root URL configuration, and the `routing` app is the home for route planning and risk assessment.

```text
backend/
  config/     Django project configuration
  routing/    Routing application
frontend/    React and TypeScript application
```

## How trip planning works

1. `frontend/src/app.tsx` renders the planner. `LocationPicker` handles location selection and `useTripPlanner` manages submission, cancellation and result state.
2. `frontend/src/api/plan.ts` sends the request to Django and validates the response. The Django view and serializer in `routing/api/` validate the request and handle HTTP errors.
3. `routing/services.py` coordinates routing, checkpoint sampling, shared weather forecasts, checkpoint assessments and route recommendation. Both weather adapters return the same hourly forecast format, normalized when fetched.
4. `routing/providers/` retrieves external data and normalizes units. `routing/domain/` calculates checkpoint distances and ETAs, weather risk, route summaries and ranking.
5. The API serializes the plan. `RouteResults` and the map use the same checkpoint weather display rules in `checkpointWeather.ts`. The user can select a route or change the forecast hour using the existing plan data.

## Local development

Use Python 3.12 or newer and Node.js 22.12 or newer from a supported release line.

From the repository root, start Django:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
DJANGO_DEBUG=1 .venv/bin/python backend/manage.py runserver
```

In another terminal, start React:

```sh
cd frontend
npm ci
npm run dev
```

Open the address printed by Vite. Its development server forwards `/api/` requests to Django at `127.0.0.1:8000`. Open `/api/health/` on the same address to check the connection.

Run `npm run build` from `frontend/` to type-check and build React. Run `DJANGO_DEBUG=1 .venv/bin/python backend/manage.py check` from the repository root to check Django.

## End-to-end tests

After installing the backend dependencies and running `npm ci` in `frontend/`, install the Playwright browser once and run the suite:

```sh
cd frontend
npx playwright install chromium
npm run test:e2e
```

The suite starts isolated Django and Vite servers on ports 18000 and 15173. It runs the real API validation, checkpoint, weather-risk, and recommendation code against synthetic routing and forecast fixtures. Place search and map style are also replaced with local browser fixtures. No provider key is needed, and these tests do not verify live provider responses, live radar, or the real map tiles. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to a compatible Chrome/Chromium executable if using an existing browser instead of Playwright's browser.

The tests cover three route options, selected routes and map checkpoints, weather at checkpoint ETAs, wind/load limits, all three sampling intervals, the 0–48-hour checkpoint forecast controls, missing weather, No Travel, a provider error, fewer alternatives, validation, keyboard selection, navigation links, and a narrow viewport. The corridor forecast heatmap scenario is marked as an expected gap because that requirement is not implemented. Synthetic results are for testing and must not be presented as live weather in the walkthrough.

## Routing provider check

The GraphHopper adapter requests up to three ordinary **car** routes; these are not verified truck-legal routes. To test the Chicago-to-Detroit example, obtain a [GraphHopper API key](https://www.graphhopper.com/) and set it in your shell without putting it in a tracked file:

```sh
export GRAPHOPPER_API_KEY='your-key-here'
.venv/bin/python backend/check_routes.py
```

The command reports the number of routes and checkpoints. The provider may return fewer than three alternatives. Checkpoint times currently use total duration and assume constant average speed; the checkpoint distances are calculated from the returned geometry and can differ from the provider's road-distance total. The adapter has offline tests, but a live response needs a key.

## Trip-planning API

With `GRAPHOPPER_API_KEY` set in the Django process, send a JSON `POST` to `/api/routing/plan/`. Use a future departure time within the available forecast; the date below is an example and must be replaced with a suitable future date:

```json
{
  "origin": {"latitude": 41.8781, "longitude": -87.6298},
  "destination": {"latitude": 42.3314, "longitude": -83.0458},
  "departure_at": "2027-01-01T10:00:00-06:00",
  "load_weight_lb": 35000,
  "sample_interval_miles": 25
}
```

The response contains route geometries in GeoJSON longitude–latitude order, checkpoint ETAs and weather, risk summaries, an optional `recommended_route_id`, and limitations. Routes with missing weather or No Travel conditions cannot be recommended. Forecasts outside the available range are marked missing. The response can contain fewer than three routes; there is no via-point fallback yet. A `400` means invalid input or too many checkpoints, `429` means a provider reached its request limit, `502` means another provider failure, and `503` means the routing key is not configured. A `429` response identifies the affected provider and upstream status.

Weather data is provided by [Open-Meteo](https://open-meteo.com/); review its current usage terms and attribution requirements before deployment.

Tomorrow.io provider selection is temporarily disabled in `backend/routing/services.py`. To re-enable it if Open-Meteo is rate-limited, restore the commented provider selection and imports, create a free [Tomorrow.io API key](https://app.tomorrow.io/) and set `TOMORROW_IO_API_KEY` in the Django environment (Render → backend service → Environment). When enabled and configured, all trip forecasts use Tomorrow.io. Keep the key server-side. The free plan allows 25 requests per hour and 500 per day; RouteGuard limits trips to 25 unique checkpoints and reuses forecasts for up to 10 minutes. For longer trips, choose a wider checkpoint interval. Tomorrow.io supplies hourly rain and snow intensity estimates and up to 120 hours of forecasts; unavailable hours or measurements remain unassessed. The API response and frontend display the forecast source. See [Tomorrow.io free plan limits](https://support.tomorrow.io/hc/en-us/articles/20273728362644-Free-API-Plan-Rate-Limits).

Route and checkpoint forecast responses are cached for ten minutes using exact coordinates. Changing the cargo weight or departure time still recalculates risk and ETAs with the cached inputs. Reverse geocoding is cached for one hour. When a provider returns HTTP 429, the backend pauses requests that would need fresh data for the upstream `Retry-After` interval, or one minute if no interval is supplied. The Django cache and request locks are local to each server process; they do not coordinate across multiple workers or instances. The forecast slider uses the already downloaded checkpoint data and updates existing map layers.

Every application API request in `frontend/src/api/` uses a query key. The browser shares in-flight queries and caches successful identical trip plans for one minute, place searches and reverse geocoding for ten minutes, and radar metadata for five minutes. Trip keys include both coordinates, departure, cargo weight, and checkpoint interval. Django reuses cached routing and weather inputs for repeat planning requests and recalculates the ETA-based risks and recommendation. Rate-limited queries wait until `Retry-After` expires (one minute when absent); other failures can be retried immediately. The health endpoint remains a live availability check. MapLibre and the browser manage map tile caching.

Checkpoint details also display forecast air temperature and visibility and flag fog weather codes. Freezing air is an advisory, not a road-surface or black-ice assessment. Forecast visibility of a quarter mile or less is highlighted separately, consistent with the [National Weather Service description of dense fog or smoke](https://www.weather.gov/mfl/visibility). These are advisory indicators, not official alerts, and do not change the assessment's wind, rain, and snow risk categories or recommendation. Forecasts can be missing or differ between providers; the app does not fetch official weather alerts or assess wind gusts.

The route map uses [MapLibre GL JS](https://maplibre.org/) and the colorful [OpenFreeMap](https://openfreemap.org/) Bright style. Route segments are colored by the higher risk of their endpoint checkpoints; segments with incomplete weather are unassessed. Select a route to emphasize it and inspect checkpoints. The 0–48-hour slider shows forecast snapshots at the checkpoint locations relative to departure; arrival-time weather and recommendation remain separate. Map tiles require network access. A weather heatmap across the wider trip corridor is not implemented yet.
