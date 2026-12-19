import json
from datetime import datetime, timezone
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError, URLError

from django.test import SimpleTestCase
from django.core.cache import cache

from routing.domain.checkpoints import RoutePoint
from routing.domain.risk import Risk, assess_weather
from routing.providers.open_meteo import fetch_forecasts, parse_forecast
from routing.providers.weather import WeatherProviderError


class OpenMeteoTests(SimpleTestCase):
    def setUp(self):
        cache.clear()
        self.data = {
            "utc_offset_seconds": 0,
            "hourly_units": {"wind_speed_10m": "mph", "rain": "mm", "showers": "mm", "snowfall": "cm"},
            "hourly": {"time": ["2026-01-01T10:00", "2026-01-01T11:00"], "wind_speed_10m": [10, 35], "rain": [0, 20.4], "showers": [0, 5], "snowfall": [0, 2.54]},
        }

    def test_selects_covering_hour_and_converts_units(self):
        weather = parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 10, 30, tzinfo=timezone.utc))
        self.assertEqual(weather.wind_mph, 35)
        assert weather.rain_in_per_hour is not None
        assert weather.snow_in_per_hour is not None
        self.assertAlmostEqual(weather.rain_in_per_hour, 1)
        self.assertAlmostEqual(weather.snow_in_per_hour, 1)
        self.assertEqual(assess_weather(weather, 0).risk, Risk.SEVERE)

    def test_accepts_open_meteo_live_wind_unit(self):
        self.data["hourly_units"]["wind_speed_10m"] = "mp/h"
        weather = parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 10, 30, tzinfo=timezone.utc))
        self.assertEqual(weather.wind_mph, 35)

    def test_includes_optional_visibility_and_fog_without_changing_risk(self):
        self.data["hourly_units"].update({"visibility": "m", "weather_code": "wmo code"})
        self.data["hourly"].update({"visibility": [100, 200], "weather_code": [45, 48]})
        weather = parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 10, tzinfo=timezone.utc))
        self.assertEqual(weather.visibility_m, 100)
        self.assertEqual(weather.weather_code, 45)
        self.assertEqual(assess_weather(weather, 0).risk, Risk.LOW)
        self.data["hourly"]["visibility"][0] = None
        self.data["hourly"]["weather_code"][0] = None
        weather = parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 10, tzinfo=timezone.utc))
        self.assertIsNone(weather.visibility_m)
        self.assertIsNone(weather.weather_code)

    def test_rejects_malformed_visibility_units(self):
        self.data["hourly_units"]["visibility"] = "ft"
        self.data["hourly"]["visibility"] = [100, 200]
        with self.assertRaises(WeatherProviderError):
            parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 10, tzinfo=timezone.utc))

    def test_freezing_air_temperature_is_optional_and_not_a_risk_score(self):
        self.data["hourly_units"]["temperature_2m"] = "°C"
        self.data["hourly"]["temperature_2m"] = [-7.1, None]
        weather = parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 10, tzinfo=timezone.utc))
        self.assertEqual(weather.temperature_c, -7.1)
        self.assertEqual(assess_weather(weather, 0).risk, Risk.LOW)
        self.assertIsNone(parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 11, tzinfo=timezone.utc)).temperature_c)
        self.data["hourly_units"]["temperature_2m"] = "°F"
        with self.assertRaises(WeatherProviderError):
            parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 10, tzinfo=timezone.utc))

    def test_missing_data_and_outside_forecast_are_not_safe(self):
        self.data["hourly"]["showers"][0] = None
        weather = parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 10, tzinfo=timezone.utc))
        self.assertEqual(assess_weather(weather, 0).missing, ("rain",))
        outside = parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 12, tzinfo=timezone.utc))
        self.assertEqual(assess_weather(outside, 0).missing, ("wind", "rain", "snow"))

    def test_rejects_bad_units_and_missing_hours(self):
        self.data["hourly_units"]["snowfall"] = "mm"
        with self.assertRaises(WeatherProviderError):
            parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 10, tzinfo=timezone.utc))
        self.data["hourly_units"]["snowfall"] = "cm"
        self.data["hourly"]["time"][1] = "2026-01-01T12:00"
        with self.assertRaises(WeatherProviderError):
            parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 10, tzinfo=timezone.utc))

    def test_fetch_single_and_multiple_locations(self):
        point = RoutePoint(41.8, -87.6)
        with patch("routing.providers.open_meteo.urlopen", return_value=BytesIO(json.dumps(self.data).encode())) as request:
            self.assertEqual(len(fetch_forecasts((point,))), 1)
            self.assertEqual(len(fetch_forecasts((point, point))), 2)
            request.assert_called_once()
        another = RoutePoint(41.9, -87.5)
        with patch("routing.providers.open_meteo.urlopen", return_value=BytesIO(json.dumps(self.data).encode())) as request:
            self.assertEqual(len(fetch_forecasts((point, another))), 2)
            self.assertIn("latitude=41.9", request.call_args.args[0])
            self.assertNotIn("41.8", request.call_args.args[0])
        with self.assertRaises(ValueError):
            fetch_forecasts(())

    def test_fetch_logs_failure_category_without_upstream_url_or_error_text(self):
        point = RoutePoint(41.8, -87.6)
        cases = (
            (HTTPError("https://example.com/private", 429, "private upstream text", {}, None), "HTTP error: status=429", "weather_rate_limited", 429),
            (URLError(TimeoutError("private upstream text")), "timeout", "weather_timeout", None),
            (URLError(OSError("private upstream text")), "network error", "weather_network_error", None),
        )
        for error, expected, code, upstream_status in cases:
            with self.subTest(error=type(error).__name__):
                cache.clear()
                with patch("routing.providers.open_meteo.urlopen", side_effect=error):
                    with self.assertLogs("routing.providers.open_meteo", level="WARNING") as logs:
                        with self.assertRaises(WeatherProviderError) as raised:
                            fetch_forecasts((point,))
                self.assertEqual(raised.exception.code, code)
                self.assertEqual(raised.exception.upstream_status, upstream_status)
                self.assertIn(expected, logs.output[0])
                self.assertNotIn("private", logs.output[0])

    def test_rate_limit_cooldown_skips_another_provider_request(self):
        point = RoutePoint(41.8, -87.6)
        error = HTTPError("https://example.com", 429, "limit", {}, None)
        with patch("routing.providers.open_meteo.urlopen", side_effect=error) as request:
            for _ in range(2):
                with self.assertRaises(WeatherProviderError) as raised:
                    fetch_forecasts((point,))
                self.assertEqual(raised.exception.upstream_status, 429)
            request.assert_called_once()

    def test_malformed_forecast_logs_validation_stage(self):
        self.data["hourly_units"] = None
        with self.assertLogs("routing.providers.open_meteo", level="WARNING") as logs:
            with self.assertRaises(WeatherProviderError) as raised:
                parse_forecast(self.data).at_eta(datetime(2026, 1, 1, 10, tzinfo=timezone.utc))
        self.assertEqual(raised.exception.validation_stage, "required weather units")
        self.assertIn("stage=required weather units", logs.output[0])
