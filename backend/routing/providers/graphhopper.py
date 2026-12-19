"""Fetch ordinary car routes from GraphHopper and normalize their geometry."""

import json
from dataclasses import dataclass
from math import isfinite
from threading import Lock
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import urlopen

from django.core.cache import cache

from routing.domain.checkpoints import RoutePoint
from routing.providers.provider_cache import cache_key, is_rate_limited, remember_rate_limit

ROUTING_URL = "https://graphhopper.com/api/1/route"
METERS_PER_MILE = 1609.344
_route_lock = Lock()


class RoutingProviderError(Exception):
    """The provider could not return a usable response."""

    def __init__(self, message: str, *, upstream_status: int | None = None):
        super().__init__(message)
        self.upstream_status = upstream_status


@dataclass(frozen=True)
class ProviderRoute:
    geometry: tuple[RoutePoint, ...]
    distance_miles: float
    duration_seconds: float


def _valid_point(point: RoutePoint) -> bool:
    return (
        isfinite(point.latitude)
        and isfinite(point.longitude)
        and -90 <= point.latitude <= 90
        and -180 <= point.longitude <= 180
    )


def parse_routes(data: object) -> tuple[ProviderRoute, ...]:
    """Convert unencoded GeoJSON coordinates (longitude, latitude) to domain points."""
    try:
        if not isinstance(data, dict) or not isinstance(data.get("paths"), list):
            raise ValueError
        routes = []
        seen_geometries = set()
        for path in data["paths"]:
            distance_meters = float(path["distance"])
            duration_milliseconds = float(path["time"])
            points = path["points"]
            if points["type"] != "LineString" or not isinstance(points["coordinates"], list):
                raise ValueError
            geometry = tuple(
                RoutePoint(latitude=float(coordinate[1]), longitude=float(coordinate[0]))
                for coordinate in points["coordinates"]
                if len(coordinate) == 2
            )
            if len(geometry) != len(points["coordinates"]) or len(geometry) < 2:
                raise ValueError
            if not all(_valid_point(point) for point in geometry) or len(set(geometry)) < 2:
                raise ValueError
            if (
                not isfinite(distance_meters)
                or distance_meters <= 0
                or not isfinite(duration_milliseconds)
                or duration_milliseconds <= 0
            ):
                raise ValueError
            if geometry not in seen_geometries:
                routes.append(ProviderRoute(
                    geometry=geometry,
                    distance_miles=distance_meters / METERS_PER_MILE,
                    duration_seconds=duration_milliseconds / 1000,
                ))
                seen_geometries.add(geometry)
        if not routes:
            raise ValueError
        return tuple(routes)
    except (KeyError, TypeError, ValueError, IndexError, OverflowError) as exc:
        raise RoutingProviderError("Routing provider returned an invalid response") from exc


def fetch_routes(origin: RoutePoint, destination: RoutePoint, api_key: str) -> tuple[ProviderRoute, ...]:
    """Request up to three real alternatives; fewer may be returned by the provider."""
    if not api_key:
        raise ValueError("A GraphHopper API key is required")
    if not _valid_point(origin) or not _valid_point(destination) or origin == destination:
        raise ValueError("Origin and destination must be distinct valid coordinates")
    key = cache_key("graphhopper-route-v1", origin, destination, api_key)
    with _route_lock:
        cached = cache.get(key)
        if cached is not None:
            return cached
        if is_rate_limited("graphhopper", api_key):
            raise RoutingProviderError("GraphHopper is rate limited", upstream_status=429)
        routes = _fetch_routes(origin, destination, api_key)
        cache.set(key, routes, timeout=600)
        return routes


def _fetch_routes(origin: RoutePoint, destination: RoutePoint, api_key: str) -> tuple[ProviderRoute, ...]:
    query = urlencode([
        ("point", f"{origin.latitude},{origin.longitude}"),
        ("point", f"{destination.latitude},{destination.longitude}"),
        ("profile", "car"),
        ("algorithm", "alternative_route"),
        ("alternative_route.max_paths", "3"),
        ("points_encoded", "false"),
        ("instructions", "false"),
        ("key", api_key),
    ])
    try:
        with urlopen(f"{ROUTING_URL}?{query}", timeout=15) as response:
            data = json.load(response)
    except HTTPError as exc:
        if exc.code == 429:
            remember_rate_limit("graphhopper", exc.headers.get("Retry-After") if exc.headers else None, api_key)
        raise RoutingProviderError("Could not retrieve routes from the routing provider", upstream_status=exc.code) from None
    except (URLError, TimeoutError, OSError, json.JSONDecodeError, UnicodeDecodeError):
        # Never include the request URL or upstream error text: either may contain the key.
        raise RoutingProviderError("Could not retrieve routes from the routing provider") from None
    return parse_routes(data)
