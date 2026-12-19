from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from django.test import SimpleTestCase
from rest_framework.test import APIClient

from routing.domain.checkpoints import RoutePoint
from routing.providers.graphhopper import ProviderRoute, RoutingProviderError
from routing.providers.open_meteo import parse_forecast
from routing.providers.weather import WeatherProviderError
from routing.services import plan_trip


class PlanApiTests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient()
        self.body = {"origin": {"latitude": 0, "longitude": 0}, "destination": {"latitude": 0, "longitude": 0.1}, "departure_at": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(), "load_weight_lb": 1000, "sample_interval_miles": 25}

    def test_invalid_requests_do_not_call_service(self):
        cases = [{"departure_at": "2026-01-01T10:00:00"}, {"origin": {"latitude": 91, "longitude": 0}}, {"sample_interval_miles": 15}, {"load_weight_lb": -1}, {"destination": self.body["origin"]}]
        with patch("routing.api.views.plan_trip") as service:
            for changes in cases:
                with self.subTest(changes=changes):
                    response = self.client.post("/api/routing/plan/", {**self.body, **changes}, format="json")
                    self.assertEqual(response.status_code, 400)
            service.assert_not_called()

    def test_valid_requests_pass_current_inputs_to_planner(self):
        with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": "secret"}), patch("routing.api.views.plan_trip") as service, patch("routing.api.views.serialize_trip_plan", return_value={"routes": []}):
            for weight, interval in ((1000, 25), (2000, 50)):
                body = {**self.body, "load_weight_lb": weight, "sample_interval_miles": interval}
                response = self.client.post("/api/routing/plan/", body, format="json")
                self.assertEqual(response.status_code, 200)
                service.assert_called_with(
                    RoutePoint(0, 0), RoutePoint(0, 0.1),
                    datetime.fromisoformat(self.body["departure_at"]), weight, interval, "secret",
                )

    def test_missing_key_and_provider_failure(self):
        with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": ""}):
            self.assertEqual(self.client.post("/api/routing/plan/", self.body, format="json").status_code, 503)
        with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": "secret"}), patch("routing.api.views.plan_trip", side_effect=RoutingProviderError("secret")):
            response = self.client.post("/api/routing/plan/", self.body, format="json")
            self.assertEqual(response.status_code, 502)
            self.assertNotIn("secret", str(response.json()))

    def test_rate_limit_response_identifies_provider(self):
        cases = (
            (WeatherProviderError("private upstream message", code="weather_rate_limited", upstream_status=429), "open_meteo", "weather_rate_limited"),
            (WeatherProviderError("private upstream message", code="weather_rate_limited", upstream_status=429, provider="tomorrow_io"), "tomorrow_io", "weather_rate_limited"),
            (WeatherProviderError("private upstream message", code="weather_rate_limited", upstream_status=403, provider="weatherapi"), "weatherapi", "weather_rate_limited"),
            (RoutingProviderError("private upstream message", upstream_status=429), "graphhopper", "routing_rate_limited"),
        )
        for error, provider, code in cases:
            with self.subTest(provider=provider):
                with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": "secret"}), patch("routing.api.views.plan_trip", side_effect=error):
                    response = self.client.post("/api/routing/plan/", self.body, format="json")
                self.assertEqual(response.status_code, 429)
                self.assertEqual(response.json()["provider"], provider)
                self.assertEqual(response.json()["code"], code)
                self.assertEqual(response.json()["upstream_status"], error.upstream_status)
                self.assertNotIn("private", str(response.json()))

    def test_response_includes_geometry_risk_and_missing_weather(self):
        departure = datetime.fromisoformat(self.body["departure_at"])
        start, end = RoutePoint(0, 0), RoutePoint(0, 0.1)
        route = ProviderRoute((start, end), 7, 1200)
        forecast = {"utc_offset_seconds": 0, "hourly_units": {"wind_speed_10m": "mph", "rain": "mm", "showers": "mm", "snowfall": "cm"}, "hourly": {"time": [(departure.replace(minute=0, second=0, microsecond=0) + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(3)], "wind_speed_10m": [0, 0, 0], "rain": [None, None, None], "showers": [0, 0, 0], "snowfall": [0, 0, 0]}}
        plan = plan_trip(start, end, departure, 1000, 25, "test", route_provider=lambda *args: (route,), weather_provider=lambda points: tuple(parse_forecast(forecast) for _ in points))
        with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": "secret"}), patch("routing.api.views.plan_trip", return_value=plan):
            response = self.client.post("/api/routing/plan/", self.body, format="json")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertIsNone(data["recommended_route_id"])
        self.assertEqual(data["routes"][0]["geometry"]["coordinates"][1], [0.1, 0])
        self.assertIn("rain", data["routes"][0]["checkpoints"][0]["missing_weather"])
        self.assertFalse(data["routes"][0]["eligible"])
        self.assertEqual(len(data["limitations"]), 3)

    def test_known_danger_is_preserved_when_another_measurement_is_missing(self):
        departure = datetime.fromisoformat(self.body["departure_at"])
        start, end = RoutePoint(0, 0), RoutePoint(0, 0.1)
        route = ProviderRoute((start, end), 7, 1200)
        times = [(departure.replace(minute=0, second=0, microsecond=0) + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(3)]
        forecast = {"utc_offset_seconds": 0, "hourly_units": {"wind_speed_10m": "mph", "rain": "mm", "showers": "mm", "snowfall": "cm"}, "hourly": {"time": times, "wind_speed_10m": [55, 55, 55], "rain": [None, None, None], "showers": [0, 0, 0], "snowfall": [0, 0, 0]}}
        plan = plan_trip(start, end, departure, 1000, 25, "test", route_provider=lambda *args: (route,), weather_provider=lambda points: tuple(parse_forecast(forecast) for _ in points))
        with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": "secret"}), patch("routing.api.views.plan_trip", return_value=plan):
            data = self.client.post("/api/routing/plan/", self.body, format="json").json()
        checkpoint = data["routes"][0]["checkpoints"][0]
        self.assertEqual(checkpoint["risk"], "no_travel")
        self.assertEqual(checkpoint["missing_weather"], ["rain"])
        self.assertFalse(data["routes"][0]["eligible"])
        self.assertIsNone(data["recommended_route_id"])

    def test_fog_forecast_is_exposed_separately_from_assessment_risk(self):
        departure = datetime.fromisoformat(self.body["departure_at"])
        start, end = RoutePoint(0, 0), RoutePoint(0, 0.1)
        route = ProviderRoute((start, end), 7, 1200)
        times = [(departure.replace(minute=0, second=0, microsecond=0) + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(3)]
        forecast = {"utc_offset_seconds": 0, "hourly_units": {"wind_speed_10m": "mph", "rain": "mm", "showers": "mm", "snowfall": "cm", "visibility": "m", "weather_code": "wmo code"}, "hourly": {"time": times, "wind_speed_10m": [0, 0, 0], "rain": [0, 0, 0], "showers": [0, 0, 0], "snowfall": [0, 0, 0], "visibility": [100, 100, 100], "weather_code": [45, 45, 45]}}
        plan = plan_trip(start, end, departure, 1000, 25, "test", route_provider=lambda *args: (route,), weather_provider=lambda points: tuple(parse_forecast(forecast) for _ in points))
        with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": "secret"}), patch("routing.api.views.plan_trip", return_value=plan):
            data = self.client.post("/api/routing/plan/", self.body, format="json").json()
        checkpoint = data["routes"][0]["checkpoints"][0]
        self.assertEqual(checkpoint["risk"], "low")
        self.assertEqual(checkpoint["weather"]["weather_code"], 45)
        self.assertEqual(checkpoint["weather"]["visibility_m"], 100)
        self.assertEqual(checkpoint["forecast"][0]["weather"]["weather_code"], 45)
