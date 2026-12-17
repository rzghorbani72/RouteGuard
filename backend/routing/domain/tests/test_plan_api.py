from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from django.test import SimpleTestCase
from rest_framework.test import APIClient

from routing.domain.checkpoints import RoutePoint
from routing.providers.graphhopper import ProviderRoute, RoutingProviderError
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

    def test_missing_key_and_provider_failure(self):
        with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": ""}):
            self.assertEqual(self.client.post("/api/routing/plan/", self.body, format="json").status_code, 503)
        with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": "secret"}), patch("routing.api.views.plan_trip", side_effect=RoutingProviderError("secret")):
            response = self.client.post("/api/routing/plan/", self.body, format="json")
            self.assertEqual(response.status_code, 502)
            self.assertNotIn("secret", str(response.json()))

    def test_response_includes_geometry_risk_and_missing_weather(self):
        departure = datetime.fromisoformat(self.body["departure_at"])
        start, end = RoutePoint(0, 0), RoutePoint(0, 0.1)
        route = ProviderRoute((start, end), 7, 1200)
        forecast = {"utc_offset_seconds": 0, "hourly_units": {"wind_speed_10m": "mph", "rain": "mm", "showers": "mm", "snowfall": "cm"}, "hourly": {"time": [(departure.replace(minute=0, second=0, microsecond=0) + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(3)], "wind_speed_10m": [0, 0, 0], "rain": [None, None, None], "showers": [0, 0, 0], "snowfall": [0, 0, 0]}}
        plan = plan_trip(start, end, departure, 1000, 25, "test", route_provider=lambda *args: (route,), weather_provider=lambda points: tuple(forecast for _ in points))
        with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": "secret"}), patch("routing.api.views.plan_trip", return_value=plan):
            response = self.client.post("/api/routing/plan/", self.body, format="json")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertIsNone(data["recommended_route_id"])
        self.assertEqual(data["routes"][0]["geometry"]["coordinates"][1], [0.1, 0])
        self.assertIn("rain", data["routes"][0]["checkpoints"][0]["missing_weather"])
        self.assertFalse(data["routes"][0]["eligible"])
        self.assertEqual(len(data["limitations"]), 3)
