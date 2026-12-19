from django.test import SimpleTestCase

from routing.domain.recommendation import Checkpoint, select_recommended_route, summarize_route
from routing.domain.risk import Risk, Weather, assess_weather


class RiskTests(SimpleTestCase):
    def test_wind_boundaries(self):
        for wind, expected in [(24.99, Risk.LOW), (25, Risk.MODERATE), (34.99, Risk.MODERATE), (35, Risk.HIGH), (44.99, Risk.HIGH), (45, Risk.SEVERE), (54.99, Risk.SEVERE), (55, Risk.NO_TRAVEL)]:
            with self.subTest(wind=wind):
                self.assertEqual(assess_weather(Weather(wind, 0, 0), 30000).risk, expected)

    def test_precipitation_boundaries(self):
        for field, values in [("rain", [(0.099, Risk.LOW), (0.1, Risk.MODERATE), (0.25, Risk.HIGH), (0.5, Risk.SEVERE), (1, Risk.SEVERE), (1.01, Risk.NO_TRAVEL)]), ("snow", [(0.49, Risk.LOW), (0.5, Risk.MODERATE), (1, Risk.HIGH), (2, Risk.SEVERE), (3, Risk.SEVERE), (3.01, Risk.NO_TRAVEL)])]:
            for value, expected in values:
                with self.subTest(field=field, value=value):
                    weather = Weather(0, value if field == "rain" else 0, value if field == "snow" else 0)
                    self.assertEqual(assess_weather(weather, 0).risk, expected)

    def test_load_and_missing_weather(self):
        self.assertEqual(assess_weather(Weather(45, 0, 0), 30000).risk, Risk.SEVERE)
        self.assertEqual(assess_weather(Weather(45, 0, 0), 30001).risk, Risk.NO_TRAVEL)
        self.assertEqual(assess_weather(Weather(35, 0, 0), 40000).risk, Risk.HIGH)
        self.assertEqual(assess_weather(Weather(35, 0, 0), 40001).risk, Risk.SEVERE)
        self.assertEqual(assess_weather(Weather(0, None, 0), 0).missing, ("rain",))
        with self.assertRaises(ValueError):
            assess_weather(Weather(-1, 0, 0), 0)

    def test_recommendation_excludes_missing_and_no_travel(self):
        def route(name, wind, duration, rain=0):
            assessment = assess_weather(Weather(wind, rain, 0), 0)
            return summarize_route(name, duration, (Checkpoint(0, assessment), Checkpoint(10, assessment)))

        safe = route("safe", 0, 200)
        self.assertEqual(select_recommended_route((route("severe", 45, 100), safe)).route_id, "safe")
        self.assertIsNone(select_recommended_route((route("unsafe", 55, 100), route("missing", 0, 100, None))))
        self.assertIsNone(route("missing", 0, 100, None).average_risk)
