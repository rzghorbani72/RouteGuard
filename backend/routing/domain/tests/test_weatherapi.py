import json
from datetime import datetime, timezone
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

from django.core.cache import cache
from django.test import SimpleTestCase

from routing.domain.checkpoints import RoutePoint
from routing.domain.risk import Risk, assess_weather
from routing.providers.weather import WeatherProviderError
from routing.providers.weatherapi import fetch_forecasts, parse_forecast


class WeatherAPITests(SimpleTestCase):
    def setUp(self):
        cache.clear()
        self.time = datetime(2026, 1, 1, 10, 30, tzinfo=timezone.utc)
        epoch = int(self.time.timestamp())
        self.hours = [
            {"time_epoch": epoch, "wind_mph": 45, "precip_mm": 25.4, "snow_cm": 0,
             "condition": {"code": 1189}, "vis_km": 0.2, "temp_c": 4},
            {"time_epoch": epoch + 3600, "wind_mph": 0, "precip_mm": 5.08, "snow_cm": 5.08,
             "condition": {"code": 1219}, "will_it_rain": 0},
            {"time_epoch": epoch + 7200, "wind_mph": 0, "precip_mm": 5.08, "snow_cm": 5.08,
             "condition": {"code": 1204}, "will_it_rain": 1},
            {"time_epoch": epoch + 10800, "wind_mph": 0, "precip_mm": 0, "condition": {"code": 1147}},
        ]
        self.data = {"forecast": {"forecastday": [{"hour": self.hours}]}}

    def test_converts_units_and_keeps_mixed_precipitation_unassessed(self):
        forecast = parse_forecast(self.data)
        weather = forecast.at_eta(self.time)
        self.assertEqual(forecast.source, "weatherapi")
        self.assertEqual(weather.rain_in_per_hour, 1)
        self.assertEqual(weather.snow_in_per_hour, 0)
        self.assertEqual(weather.visibility_m, 200)
        self.assertEqual(weather.temperature_c, 4)
        self.assertEqual(assess_weather(weather, 30001).risk, Risk.NO_TRAVEL)
        snow = forecast.hours[1][1]
        self.assertEqual(snow.rain_in_per_hour, 0)
        self.assertEqual(snow.snow_in_per_hour, 2)
        mixed = forecast.hours[2][1]
        self.assertEqual(assess_weather(mixed, 0).missing, ("rain",))
        self.assertEqual(assess_weather(mixed, 0).risk, Risk.SEVERE)
        missing = forecast.hours[3][1]
        self.assertEqual(missing.weather_code, 48)
        self.assertEqual(assess_weather(missing, 0).missing, ("snow",))

    def test_rejects_nonconsecutive_timestamps(self):
        self.hours[1]["time_epoch"] += 3600
        with self.assertRaises(WeatherProviderError):
            parse_forecast(self.data)

    def test_fetches_three_days_and_caches_forecasts_by_point(self):
        points = (RoutePoint(38, 46), RoutePoint(39, 47))
        with patch("routing.providers.weatherapi.urlopen", side_effect=lambda *args, **kwargs: BytesIO(json.dumps(self.data).encode())) as request:
            forecasts = fetch_forecasts(points, "test-key")
            self.assertEqual(forecasts, fetch_forecasts(points, "test-key"))
        self.assertEqual(len(forecasts), 2)
        self.assertEqual(request.call_count, 2)
        for call in request.call_args_list:
            query = parse_qs(urlsplit(call.args[0]).query)
            self.assertEqual(query["days"], ["3"])
            self.assertEqual(query["key"], ["test-key"])

    def test_quota_errors_block_subsequent_requests_without_exposing_key(self):
        for status, body in ((429, b"{}"), (403, b'{"error":{"code":2007}}')):
            with self.subTest(status=status):
                cache.clear()
                error = HTTPError("https://example.com/?key=secret", status, "private upstream text", {}, BytesIO(body))
                with patch("routing.providers.weatherapi.urlopen", side_effect=error) as request:
                    with self.assertLogs("routing.providers.weatherapi", level="WARNING") as logs:
                        with self.assertRaises(WeatherProviderError) as raised:
                            fetch_forecasts((RoutePoint(38, 46),), "secret")
                        self.assertEqual(raised.exception.upstream_status, status)
                        self.assertEqual(raised.exception.code, "weather_rate_limited")
                        with self.assertRaises(WeatherProviderError) as cached:
                            fetch_forecasts((RoutePoint(38, 46),), "secret")
                        self.assertEqual(cached.exception.code, "weather_rate_limited")
                    request.assert_called_once()
                self.assertNotIn("secret", str(logs.output))
