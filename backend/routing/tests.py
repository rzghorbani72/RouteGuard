from django.test import SimpleTestCase
from rest_framework.test import APIClient


class HealthEndpointTests(SimpleTestCase):
    def setUp(self) -> None:
        self.client = APIClient()

    def test_health_returns_json_status(self) -> None:
        response = self.client.get("/api/health/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    def test_health_rejects_post(self) -> None:
        response = self.client.post("/api/health/")

        self.assertEqual(response.status_code, 405)

    def test_health_returns_json_for_browser_accept_header(self) -> None:
        response = self.client.get(
            "/api/health/",
            HTTP_ACCEPT="text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})
