import json
from datetime import datetime, timezone
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError

from django.core.cache import cache
from django.test import SimpleTestCase

from routing.domain.checkpoints import RoutePoint
from routing.domain.risk import Risk, assess_weather
from routing.providers.open_meteo import WeatherProviderError
from routing.providers.tomorrow import fetch_forecasts, parse_forecast


class TomorrowTests(SimpleTestCase):
    def setUp(self):
        cache.clear()
        self.data = {"timelines": {"hourly": [
            {"time": "2026-01-01T10:00:00Z", "values": {
                "windSpeed": 10, "rainIntensity": 25.4, "snowIntensity": 50.8,
                "visibility": 0.2, "weatherCode": 2000, "temperature": -4,
            }},
            {"time": "2026-01-01T11:00:00Z", "values": {"windSpeed": 0, "snowIntensity": 0}},
        ]}}

    def test_normalizes_units_and_does_not_invent_missing_precipitation(self):
        forecast = parse_forecast(self.data)
        weather = forecast.at_eta(datetime(2026, 1, 1, 10, tzinfo=timezone.utc))
        assert weather.wind_mph is not None
        assert weather.rain_in_per_hour is not None
        assert weather.snow_in_per_hour is not None
        self.assertAlmostEqual(weather.wind_mph, 22.369, places=3)
        self.assertAlmostEqual(weather.rain_in_per_hour, 1.0)
        self.assertAlmostEqual(weather.snow_in_per_hour, 2.0)
        self.assertEqual(weather.visibility_m, 200)
        self.assertEqual(weather.weather_code, 45)
        self.assertEqual(weather.temperature_c, -4)
        self.assertEqual(assess_weather(weather, 0).risk, Risk.SEVERE)
        missing = forecast.at_eta(datetime(2026, 1, 1, 10, 30, tzinfo=timezone.utc))
        self.assertEqual(assess_weather(missing, 0).missing, ("rain",))
        outside = forecast.at_eta(datetime(2026, 1, 1, 12, tzinfo=timezone.utc))
        self.assertEqual(assess_weather(outside, 0).missing, ("wind", "rain", "snow"))

    def test_caches_forecast_and_rejects_trips_over_free_limit(self):
        point = RoutePoint(38, 46)
        with patch("routing.providers.tomorrow.urlopen", return_value=BytesIO(json.dumps(self.data).encode())) as request:
            first = fetch_forecasts((point,), "test-key")
            self.assertEqual(first, fetch_forecasts((point,), "test-key"))
            with self.assertRaises(ValueError):
                fetch_forecasts(tuple(RoutePoint(38, 46 + i / 100) for i in range(26)), "test-key")
            request.assert_called_once()
            self.assertIn("units=metric", request.call_args.args[0])

    def test_rate_limit_is_reported_without_exposing_key(self):
        error = HTTPError("https://example.com/?apikey=secret", 429, "private upstream text", {}, None)
        with patch("routing.providers.tomorrow.urlopen", side_effect=error) as request:
            with self.assertLogs("routing.providers.tomorrow", level="WARNING") as logs:
                for _ in range(2):
                    with self.assertRaises(WeatherProviderError) as raised:
                        fetch_forecasts((RoutePoint(38, 46),), "secret")
            request.assert_called_once()
        self.assertEqual(raised.exception.code, "weather_rate_limited")
        self.assertEqual(raised.exception.upstream_status, 429)
        self.assertEqual(raised.exception.provider, "tomorrow_io")
        self.assertNotIn("secret", logs.output[0])
