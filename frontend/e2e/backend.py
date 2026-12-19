"""Run the real API with deterministic provider fixtures for browser tests only."""
import os
import sys
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'backend'))
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
os.environ['DJANGO_DEBUG'] = '1'
os.environ['GRAPHOPPER_API_KEY'] = 'e2e-placeholder'

import django  # noqa: E402
django.setup()
from django.core.management import execute_from_command_line  # noqa: E402
from routing.domain.checkpoints import RoutePoint  # noqa: E402
from routing.providers.graphhopper import ProviderRoute, RoutingProviderError  # noqa: E402
from routing.providers.open_meteo import parse_forecast  # noqa: E402
from routing.services import plan_trip  # noqa: E402


def fixture_plan(origin, destination, departure, load_weight_lb, sample_interval_miles, key):
    """Use synthetic routes and hourly forecasts, while exercising real domain logic.

    Load 777 simulates missing weather, 555 hazardous wind on every route,
    333 one route, and 999 a provider failure.
    These sentinel values are confined to this test-only process.
    """
    if load_weight_lb == 999:
        raise RoutingProviderError('fixture failure')

    def route_provider(start, end, _key):
        middle_lon = (start.longitude + end.longitude) / 2
        geometries = [
            (start, RoutePoint(43.2, middle_lon), end),
            (start, RoutePoint(41.1, middle_lon), end),
            (start, RoutePoint(42.8, middle_lon), end),
        ]
        routes = tuple(ProviderRoute(geometry, 350 + i * 20, 6 * 3600 + i * 1200) for i, geometry in enumerate(geometries))
        return routes[:1] if load_weight_lb == 333 else routes

    def weather_provider(points):
        start = departure.replace(minute=0, second=0, microsecond=0) - timedelta(hours=1)
        timestamps = [start + timedelta(hours=i) for i in range(110)]
        forecasts = []
        for point in points:
            wind = 55 if load_weight_lb == 555 else 45 if point.latitude > 42.9 else 26 if point.latitude > 42.55 else 8
            snow = [2.54 if timestamp >= departure + timedelta(hours=24) else 0 for timestamp in timestamps]
            forecasts.append({
                'utc_offset_seconds': 0,
                'hourly_units': {'wind_speed_10m': 'mph', 'rain': 'mm', 'showers': 'mm', 'snowfall': 'cm', 'visibility': 'm', 'weather_code': 'wmo code', 'temperature_2m': '°C'},
                'hourly': {'time': [timestamp.strftime('%Y-%m-%dT%H:%M') for timestamp in timestamps],
                           'wind_speed_10m': [wind] * len(timestamps), 'rain': [None if load_weight_lb == 777 else 0] * len(timestamps),
                           'showers': [0] * len(timestamps), 'snowfall': snow, 'visibility': [12000] * len(timestamps),
                           'weather_code': [0] * len(timestamps), 'temperature_2m': [5] * len(timestamps)},
            })
        return tuple(parse_forecast(forecast) for forecast in forecasts)

    return plan_trip(origin, destination, departure, load_weight_lb, sample_interval_miles, key,
                     route_provider=route_provider, weather_provider=weather_provider)


if __name__ == '__main__':
    with patch('routing.api.views.plan_trip', side_effect=fixture_plan):
        execute_from_command_line(['manage.py', 'runserver', '127.0.0.1:18000', '--noreload'])
