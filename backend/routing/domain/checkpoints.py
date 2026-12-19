"""Sample road geometry and estimate arrival times without provider dependencies."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from math import asin, cos, isfinite, radians, sin, sqrt

# Mean Earth radius; distances are approximate great-circle distances.
EARTH_RADIUS_MILES = 3958.7613
SUPPORTED_INTERVALS = (10, 25, 50)


@dataclass(frozen=True)
class RoutePoint:
    latitude: float
    longitude: float


@dataclass(frozen=True)
class SampledCheckpoint:
    point: RoutePoint
    distance_miles: float
    eta: datetime


@dataclass(frozen=True)
class GeometrySegment:
    start: RoutePoint
    end: RoutePoint
    start_mile: float
    length_miles: float

    @property
    def end_mile(self) -> float:
        return self.start_mile + self.length_miles


def _great_circle_distance_miles(start: RoutePoint, end: RoutePoint) -> float:
    start_latitude = radians(start.latitude)
    end_latitude = radians(end.latitude)
    latitude_delta = end_latitude - start_latitude
    longitude_delta = radians(end.longitude - start.longitude)
    haversine = (
        sin(latitude_delta / 2) ** 2
        + cos(start_latitude) * cos(end_latitude) * sin(longitude_delta / 2) ** 2
    )
    return 2 * EARTH_RADIUS_MILES * asin(min(1.0, sqrt(haversine)))


def sample_checkpoints(
    geometry: tuple[RoutePoint, ...],
    interval_miles: int,
    departure: datetime,
    duration_seconds: float,
) -> tuple[SampledCheckpoint, ...]:
    """Include both ends; interpolate location and time along geometry distance.

    Timing assumes a constant average speed because only total duration is given.
    """
    if interval_miles not in SUPPORTED_INTERVALS:
        raise ValueError("Checkpoint interval must be 10, 25, or 50 miles")
    if departure.tzinfo is None or departure.utcoffset() is None:
        raise ValueError("Departure must include a timezone")
    if not isfinite(duration_seconds) or duration_seconds <= 0:
        raise ValueError("Duration must be positive and finite")
    if len(geometry) < 2:
        raise ValueError("Route geometry needs at least two points")
    for point in geometry:
        if not (isfinite(point.latitude) and isfinite(point.longitude)) or not (
            -90 <= point.latitude <= 90 and -180 <= point.longitude <= 180
        ):
            raise ValueError("Route coordinates are invalid")

    segments = []
    total_miles = 0.0
    for start, end in zip(geometry, geometry[1:]):
        length_miles = _great_circle_distance_miles(start, end)
        if length_miles > 0:
            segments.append(GeometrySegment(start, end, total_miles, length_miles))
            total_miles += length_miles
    if total_miles == 0:
        raise ValueError("Route geometry must have a positive length")

    departure_utc = departure.astimezone(timezone.utc)
    checkpoint_miles = [0.0]
    next_mile = float(interval_miles)
    while next_mile < total_miles:
        checkpoint_miles.append(next_mile)
        next_mile += interval_miles
    checkpoint_miles.append(total_miles)

    checkpoints = []
    segment_index = 0
    for distance_miles in checkpoint_miles:
        while (
            segment_index < len(segments) - 1
            and distance_miles > segments[segment_index].end_mile
        ):
            segment_index += 1
        segment = segments[segment_index]
        start, end = segment.start, segment.end
        fraction = min(1.0, max(0.0, (distance_miles - segment.start_mile) / segment.length_miles))
        # Use the shorter longitude direction when a segment crosses the antimeridian.
        longitude_delta = (end.longitude - start.longitude + 180) % 360 - 180
        longitude = (start.longitude + fraction * longitude_delta + 180) % 360 - 180
        point = RoutePoint(start.latitude + fraction * (end.latitude - start.latitude), longitude)
        if distance_miles == 0:
            point = geometry[0]
        elif distance_miles == total_miles:
            point = geometry[-1]
        eta = departure_utc + timedelta(seconds=duration_seconds * distance_miles / total_miles)
        checkpoints.append(SampledCheckpoint(point, distance_miles, eta))
    return tuple(checkpoints)
