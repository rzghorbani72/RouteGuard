from datetime import datetime, timedelta, timezone

from django.test import SimpleTestCase

from routing.domain.checkpoints import RoutePoint, sample_checkpoints


class CheckpointTests(SimpleTestCase):
    def setUp(self):
        self.departure = datetime(2026, 1, 1, 23, tzinfo=timezone(timedelta(hours=-5)))
        self.geometry = (RoutePoint(0, 0), RoutePoint(0, 1))

    def test_samples_route_and_arrival_times(self):
        points = sample_checkpoints(self.geometry, 25, self.departure, 7200)
        self.assertEqual(len(points), 4)
        self.assertEqual([p.distance_miles for p in points[:-1]], [0, 25, 50])
        self.assertEqual(points[0].point, self.geometry[0])
        self.assertEqual(points[-1].point, self.geometry[-1])
        self.assertAlmostEqual(points[-1].distance_miles, 69.09, places=1)
        self.assertEqual(points[0].eta, datetime(2026, 1, 2, 4, tzinfo=timezone.utc))
        self.assertEqual(points[-1].eta, points[0].eta + timedelta(hours=2))
        self.assertAlmostEqual(points[1].point.longitude, 25 / points[-1].distance_miles)

    def test_short_route_and_duplicate_points(self):
        start, end = RoutePoint(0, 0), RoutePoint(0, 0.01)
        points = sample_checkpoints((start, start, end, end), 50, self.departure, 100)
        self.assertEqual(len(points), 2)
        self.assertEqual((points[0].point, points[-1].point), (start, end))

    def test_antimeridian_interpolation(self):
        points = sample_checkpoints((RoutePoint(0, 179), RoutePoint(0, -179)), 50, self.departure, 100)
        self.assertGreater(abs(points[1].point.longitude), 179)

    def test_invalid_inputs(self):
        cases = [
            (self.geometry, 15, self.departure, 100),
            (self.geometry, 25, datetime(2026, 1, 1), 100),
            (self.geometry, 25, self.departure, float('inf')),
            ((RoutePoint(91, 0), RoutePoint(0, 0)), 25, self.departure, 100),
            ((self.geometry[0], self.geometry[0]), 25, self.departure, 100),
        ]
        for geometry, interval, departure, duration in cases:
            with self.subTest(geometry=geometry, interval=interval, departure=departure, duration=duration):
                with self.assertRaises(ValueError):
                    sample_checkpoints(geometry, interval, departure, duration)
