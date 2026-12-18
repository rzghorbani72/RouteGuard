import json
from io import BytesIO
from unittest.mock import patch
from urllib.error import HTTPError, URLError

from django.test import SimpleTestCase
from django.core.cache import cache
from rest_framework.test import APIClient

from routing.domain.checkpoints import RoutePoint
from routing.providers.geocoding import GeocodingProviderError, reverse_geocode


class ReverseGeocodeTests(SimpleTestCase):
    def setUp(self):
        cache.clear()

    def test_provider_returns_place_and_keeps_key_private(self):
        response = {"hits": [{"name": "Chicago", "city": "Chicago", "state": "Illinois", "country": "United States"}]}
        with patch("routing.providers.geocoding.urlopen", return_value=BytesIO(json.dumps(response).encode())):
            self.assertEqual(reverse_geocode(RoutePoint(41.8, -87.6), "key"), "Chicago, Illinois, United States")
        with patch("routing.providers.geocoding.urlopen", side_effect=URLError("secret")):
            with self.assertRaises(GeocodingProviderError) as error:
                reverse_geocode(RoutePoint(41.8, -87.6), "secret")
        self.assertNotIn("secret", str(error.exception))

    def test_endpoint_validates_and_returns_name(self):
        client = APIClient()
        with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": "key"}), patch("routing.api.views.reverse_geocode", return_value="Chicago") as provider:
            response = client.get("/api/routing/reverse-geocode/", {"latitude": 41.8, "longitude": -87.6})
            self.assertEqual(response.json(), {"name": "Chicago"})
            self.assertEqual(client.get("/api/routing/reverse-geocode/", {"latitude": 91, "longitude": 0}).status_code, 400)
            provider.assert_called_once()

    def test_missing_key_and_no_result(self):
        client = APIClient()
        with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": ""}):
            self.assertEqual(client.get("/api/routing/reverse-geocode/", {"latitude": 0, "longitude": 0}).status_code, 503)
        with patch("routing.providers.geocoding.urlopen", return_value=BytesIO(b'{"hits": []}')):
            self.assertIsNone(reverse_geocode(RoutePoint(0, 0), "key"))

    def test_rate_limit_response(self):
        error = HTTPError("https://example.com/?key=secret", 429, "private upstream text", {}, None)
        with patch.dict("os.environ", {"GRAPHOPPER_API_KEY": "secret"}), patch("routing.providers.geocoding.urlopen", side_effect=error):
            response = APIClient().get("/api/routing/reverse-geocode/", {"latitude": 0, "longitude": 0})
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json()["provider"], "graphhopper")
        self.assertEqual(response.json()["code"], "geocoding_rate_limited")
