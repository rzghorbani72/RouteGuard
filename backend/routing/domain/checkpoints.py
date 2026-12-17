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


def _distance(start: RoutePoint, end: RoutePoint) -> float:
    lat1, lat2 = radians(start.latitude), radians(end.latitude)
    delta_lat = lat2 - lat1
    delta_lon = radians(end.longitude - start.longitude)
    haversine = sin(delta_lat / 2) ** 2 + cos(lat1) * cos(lat2) * sin(delta_lon / 2) ** 2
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
    total = 0.0
    for start, end in zip(geometry, geometry[1:]):
        length = _distance(start, end)
        if length > 0:
            segments.append((start, end, total, length))
            total += length
    if total == 0:
        raise ValueError("Route geometry must have a positive length")

    departure_utc = departure.astimezone(timezone.utc)
    targets = [0.0]
    target = float(interval_miles)
    while target < total:
        targets.append(target)
        target += interval_miles
    targets.append(total)

    checkpoints = []
    segment_index = 0
    for distance in targets:
        while segment_index < len(segments) - 1 and distance > segments[segment_index][2] + segments[segment_index][3]:
            segment_index += 1
        start, end, segment_start, length = segments[segment_index]
        fraction = min(1.0, max(0.0, (distance - segment_start) / length))
        # Use the shorter longitude direction when a segment crosses the antimeridian.
        longitude_delta = (end.longitude - start.longitude + 180) % 360 - 180
        longitude = (start.longitude + fraction * longitude_delta + 180) % 360 - 180
        point = RoutePoint(start.latitude + fraction * (end.latitude - start.latitude), longitude)
        if distance == 0:
            point = geometry[0]
        elif distance == total:
            point = geometry[-1]
        eta = departure_utc + timedelta(seconds=duration_seconds * distance / total)
        checkpoints.append(SampledCheckpoint(point, distance, eta))
    return tuple(checkpoints)
