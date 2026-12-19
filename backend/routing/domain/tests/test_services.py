from datetime import datetime, timedelta, timezone
from unittest.mock import Mock, patch

from django.test import SimpleTestCase

from routing.domain.checkpoints import RoutePoint
from routing.domain.risk import Risk, Weather
from routing.providers.graphhopper import ProviderRoute
from routing.providers.open_meteo import parse_forecast
from routing.providers.weather import Forecast, WeatherProviderError
from routing.services import plan_trip


class PlanTripTests(SimpleTestCase):
    def setUp(self):
        self.now = datetime(2026, 1, 1, 9, tzinfo=timezone.utc)
        self.departure = self.now + timedelta(hours=1)
        self.origin = RoutePoint(0, 0)
        self.destination = RoutePoint(0, 0.1)
        self.routes = (
            ProviderRoute((self.origin, RoutePoint(0.01, 0.05), self.destination), 8, 1200),
            ProviderRoute((self.origin, RoutePoint(-0.01, 0.05), self.destination), 8, 1800),
        )
        self.forecast = {
            "utc_offset_seconds": 0,
            "hourly_units": {"wind_speed_10m": "mph", "rain": "mm", "showers": "mm", "snowfall": "cm"},
            "hourly": {"time": ["2026-01-01T10:00", "2026-01-01T11:00"], "wind_speed_10m": [0, 0], "rain": [0, 0], "showers": [0, 0], "snowfall": [0, 0]},
        }
        self.route_provider = Mock(return_value=self.routes)
        self.weather_provider = Mock(side_effect=lambda points: tuple(parse_forecast(self.forecast) for _ in points))

    def plan(self, **kwargs):
        params = dict(origin=self.origin, destination=self.destination, departure=self.departure, load_weight_lb=0, interval_miles=25, api_key="test", route_provider=self.route_provider, weather_provider=self.weather_provider, now=self.now)
        params.update(kwargs)
        return plan_trip(**params)

    def test_plans_and_recommends_faster_equal_risk_route(self):
        result = self.plan()
        self.assertEqual(len(result.routes), 2)
        self.assertEqual(result.recommended_route_id, result.routes[0].summary.route_id)
        self.assertEqual(result.routes[0].checkpoints[0].assessment.risk, Risk.LOW)
        self.assertEqual(len(self.weather_provider.call_args.args[0]), 2)  # shared endpoints
        self.assertEqual(result.routes[0].checkpoints[-1].location.eta, self.departure + timedelta(seconds=1200))

    def test_missing_weather_blocks_recommendation(self):
        self.forecast["hourly"]["rain"] = [None, None]
        result = self.plan()
        self.assertIsNone(result.recommended_route_id)
        self.assertFalse(result.routes[0].summary.eligible)
        self.assertIn("rain", result.routes[0].checkpoints[0].assessment.missing)

    def test_hourly_forecast_uses_load_rules_and_marks_outside_range_missing(self):
        self.forecast["hourly"]["wind_speed_10m"] = [0, 45]
        result = self.plan(load_weight_lb=30001)
        forecast = result.routes[0].checkpoints[0].forecast
        self.assertEqual(len(forecast), 49)
        self.assertEqual(forecast[0][1].risk, Risk.LOW)
        self.assertEqual(forecast[1][1].risk, Risk.NO_TRAVEL)
        self.assertEqual(forecast[48][1].missing, ("wind", "rain", "snow"))

    def test_outside_forecast_and_no_travel_block_recommendation(self):
        self.forecast["hourly"]["wind_speed_10m"] = [55, 55]
        self.assertIsNone(self.plan().recommended_route_id)
        self.assertIsNone(self.plan(departure=self.departure + timedelta(days=1)).recommended_route_id)

    def test_invalid_inputs_are_rejected_before_provider_calls(self):
        for params in ({"load_weight_lb": -1}, {"interval_miles": 12}, {"departure": self.now - timedelta(seconds=1)}):
            with self.subTest(params=params), self.assertRaises(ValueError):
                self.plan(**params)
        self.route_provider.assert_not_called()

    def test_rejects_mismatched_weather_batch(self):
        self.weather_provider.return_value = ()
        self.weather_provider.side_effect = None
        with self.assertRaises(WeatherProviderError):
            self.plan()

    def test_uses_open_meteo_even_with_tomorrow_key(self):
        forecast = Forecast(((self.departure, Weather(45, 0, 0)), (self.departure + timedelta(hours=1), Weather(45, 0, 0))), source="open_meteo")
        with patch.dict("os.environ", {"TOMORROW_IO_API_KEY": "test-key", "WEATHER_IO_API_KEY": ""}), patch("routing.services.fetch_forecasts", side_effect=lambda points: tuple(forecast for _ in points)):
            result = self.plan(weather_provider=None, load_weight_lb=30001)
        self.assertEqual(result.weather_source, "open_meteo")
        self.assertEqual(result.routes[0].checkpoints[0].assessment.risk, Risk.NO_TRAVEL)
        self.assertIsNone(result.recommended_route_id)

    def test_selects_weatherapi_when_key_is_configured(self):
        forecast = Forecast(((self.departure, Weather(45, 0, 0)), (self.departure + timedelta(hours=1), Weather(45, 0, 0))), source="weatherapi")
        with patch.dict("os.environ", {"WEATHER_IO_API_KEY": "test-key"}), patch("routing.services.fetch_weatherapi_forecasts", side_effect=lambda points, api_key: tuple(forecast for _ in points)) as provider:
            result = self.plan(weather_provider=None, load_weight_lb=30001)
        self.assertEqual(provider.call_args.kwargs["api_key"], "test-key")
        self.assertEqual(result.weather_source, "weatherapi")
        self.assertEqual(result.routes[0].checkpoints[0].assessment.risk, Risk.NO_TRAVEL)
