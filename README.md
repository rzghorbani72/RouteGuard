# RouteGuard

RouteGuard is a weather-aware route planning application that helps truck drivers and dispatchers compare routes based on forecast conditions, cargo weight, and travel time.

## Features

- Compare up to three route alternatives with distance, duration, and risk summaries.
- Assess wind, rain, and snow at estimated checkpoint arrival times, with configurable 10-, 25-, or 50-mile intervals.
- Recommend an eligible route based on weather risk and travel time.
- Explore risk-colored routes, a 48-hour checkpoint forecast, and current weather radar on an interactive map.

## Tech Stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, TypeScript, Vite, MapLibre GL JS, OpenFreeMap |
| Backend | Django, Django REST Framework |
| Data providers | GraphHopper, Open-Meteo, WeatherAPI.com, RainViewer |
| Testing | Django test runner, Playwright |

## Getting Started

Requires Python 3.12+ and Node.js 22.12+.

Install the backend dependencies and start Django from the repository root.

```bash
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
export GRAPHOPPER_API_KEY='your-api-key'
DJANGO_DEBUG=1 .venv/bin/python backend/manage.py runserver
```

Start the frontend in a second terminal.

```bash
cd frontend
npm ci
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). Vite proxies `/api` requests to Django on port 8000.

### Configuration

| Environment variable | Purpose |
| --- | --- |
| `GRAPHOPPER_API_KEY` | [GraphHopper](https://www.graphhopper.com/) key required for live routing and reverse geocoding. |
| `WEATHER_IO_API_KEY` | Optional [WeatherAPI.com](https://www.weatherapi.com/) key. The default weather provider is Open-Meteo. |
| `DJANGO_DEBUG` | Set to `1` for local development. |
| `DJANGO_SECRET_KEY` | Required outside debug mode. |
| `DJANGO_ALLOWED_HOSTS` | Comma-separated list of allowed backend hosts. |

Configure API keys in the backend environment.

### React Native app (Expo)

The native client is in `mobile/`. It currently supports coordinate-based trip
planning and route comparison, city search, a route map, checkpoint weather,
and a forecast hour selector. Start Django as above, then run:

```bash
cd mobile
npm install
npm run start
```

Expo uses `http://10.0.2.2:8000` as the Android emulator default. Set
`EXPO_PUBLIC_API_URL` to a backend address reachable from the device for iOS
simulator or a physical phone (for example, your development machine's LAN IP).
The phone and backend must be on a network that permits the connection.
The Android emulator requires a Google Maps API key for native map tiles in a
standalone build; Expo Go can use its bundled map configuration.

## API

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/routing/plan/` | Generate a trip plan with routes, checkpoint forecasts, risk summaries, and a recommendation when available. |
| `GET` | `/api/routing/reverse-geocode/` | Resolve coordinates to a place name. |
| `GET` | `/api/health/` | Check backend availability. |

The planning endpoint accepts origin and destination coordinates, an ISO 8601 departure time with a timezone offset, cargo weight in pounds, and the checkpoint interval in miles.

## Testing

Run the backend tests from the repository root.

```bash
DJANGO_DEBUG=1 .venv/bin/python backend/manage.py test routing
```

Build the frontend and run the end-to-end tests from `frontend/`.

```bash
npm run build
npx playwright install chromium
npm run test:e2e
```

End-to-end tests use simulated provider responses and require no API keys.

## Limitations

- Routes use GraphHopper's car profile and require independent verification of truck restrictions.
- Checkpoint ETAs assume constant average speed. Forecast coverage and available route alternatives depend on the providers.
- Routes with missing weather or No Travel conditions are excluded from recommendations.
- The forecast visualization covers route checkpoints. A corridor-wide weather heatmap is pending.
- Risk assessments use forecast wind, rain, and snow. Temperature, fog, and visibility are advisory indicators.
