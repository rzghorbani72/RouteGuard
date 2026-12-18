import json
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlparse

from django.test import SimpleTestCase
from django.core.cache import cache

from routing.domain.checkpoints import RoutePoint, sample_checkpoints
from routing.providers.graphhopper import RoutingProviderError, fetch_routes, parse_routes
from datetime import datetime, timezone


class GraphHopperTests(SimpleTestCase):
    def setUp(self):
        cache.clear()
        self.path = {"distance": 16093.44, "time": 1200000, "points": {"type": "LineString", "coordinates": [[-87.63, 41.88], [-87.4, 41.9]]}}

    def test_normalizes_and_samples_response(self):
        route = parse_routes({"paths": [self.path, self.path]})[0]
        self.assertEqual(len(parse_routes({"paths": [self.path, self.path]})), 1)
        self.assertEqual(route.geometry[0], RoutePoint(41.88, -87.63))
        self.assertAlmostEqual(route.distance_miles, 10)
        self.assertEqual(route.duration_seconds, 1200)
        samples = sample_checkpoints(route.geometry, 10, datetime(2026, 1, 1, tzinfo=timezone.utc), route.duration_seconds)
        self.assertEqual(samples[-1].point, route.geometry[-1])

    def test_request_parameters_and_partial_alternatives(self):
        with patch("routing.providers.graphhopper.urlopen", return_value=BytesIO(json.dumps({"paths": [self.path]}).encode())) as request:
            routes = fetch_routes(RoutePoint(41.88, -87.63), RoutePoint(42.33, -83.05), "test-key")
            self.assertEqual(routes, fetch_routes(RoutePoint(41.88, -87.63), RoutePoint(42.33, -83.05), "test-key"))
            request.assert_called_once()
        params = parse_qs(urlparse(request.call_args.args[0]).query)
        self.assertEqual(params["point"], ["41.88,-87.63", "42.33,-83.05"])
        self.assertEqual(params["alternative_route.max_paths"], ["3"])
        self.assertEqual(params["points_encoded"], ["false"])
        self.assertEqual(len(routes), 1)

    def test_rejects_bad_provider_data(self):
        for data in ({}, {"paths": []}, {"paths": [{**self.path, "distance": -1}]}, {"paths": [{**self.path, "points": {"type": "LineString", "coordinates": [[0, 100], [1, 2]]}}]}):
            with self.subTest(data=data), self.assertRaises(RoutingProviderError):
                parse_routes(data)

    def test_provider_errors_do_not_expose_key(self):
        with patch("routing.providers.graphhopper.urlopen", side_effect=URLError("secret-key")):
            with self.assertRaises(RoutingProviderError) as caught:
                fetch_routes(RoutePoint(0, 0), RoutePoint(1, 1), "secret-key")
        self.assertNotIn("secret-key", str(caught.exception))

    def test_http_429_is_preserved(self):
        error = HTTPError("https://example.com/?key=secret", 429, "private upstream text", {}, None)
        with patch("routing.providers.graphhopper.urlopen", side_effect=error) as request:
            for _ in range(2):
                with self.assertRaises(RoutingProviderError) as caught:
                    fetch_routes(RoutePoint(0, 0), RoutePoint(1, 1), "secret")
            request.assert_called_once()
        self.assertEqual(caught.exception.upstream_status, 429)
        self.assertNotIn("secret", str(caught.exception))

    def test_invalid_request(self):
        with self.assertRaises(ValueError):
            fetch_routes(RoutePoint(0, 0), RoutePoint(0, 0), "key")
