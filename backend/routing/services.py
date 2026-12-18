"""Coordinate route planning without coupling domain calculations to HTTP views."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from math import isfinite
from typing import Callable

from routing.domain.checkpoints import RoutePoint, SampledCheckpoint, sample_checkpoints
from routing.domain.recommendation import Checkpoint, Route, RouteSummary, recommend_route, summarize_route
from routing.domain.risk import RiskAssessment, Weather, assess_weather
from routing.providers.graphhopper import ProviderRoute, fetch_routes
from routing.providers.open_meteo import MAX_POINTS, WeatherProviderError, fetch_forecasts, weather_at_eta

# Bound provider requests and processing even for exceptionally long trips.
MAX_WEATHER_POINTS = 300


@dataclass(frozen=True)
class PlannedCheckpoint:
    location: SampledCheckpoint
    weather: Weather
    assessment: RiskAssessment
    forecast: tuple[tuple[Weather, RiskAssessment], ...]


@dataclass(frozen=True)
class PlannedRoute:
    provider_route: ProviderRoute
    checkpoints: tuple[PlannedCheckpoint, ...]
    summary: RouteSummary


@dataclass(frozen=True)
class TripPlan:
    routes: tuple[PlannedRoute, ...]
    recommended_route_id: str | None


def plan_trip(
    origin: RoutePoint,
    destination: RoutePoint,
    departure: datetime,
    load_weight_lb: float,
    interval_miles: int,
    api_key: str,
    *,
    route_provider: Callable[[RoutePoint, RoutePoint, str], tuple[ProviderRoute, ...]] = fetch_routes,
    weather_provider: Callable[[tuple[RoutePoint, ...]], tuple[object, ...]] = fetch_forecasts,
    now: datetime | None = None,
) -> TripPlan:
    """Plan routes using current forecasts; provider functions can be replaced in tests."""
    current = datetime.now(timezone.utc) if now is None else now
    if departure.tzinfo is None or departure.utcoffset() is None or current.tzinfo is None or current.utcoffset() is None:
        raise ValueError("Departure and current time must include a timezone")
    if departure < current:
        raise ValueError("Departure must not be in the past")
    if not isfinite(load_weight_lb) or load_weight_lb < 0:
        raise ValueError("Load weight must be non-negative and finite")
    if interval_miles not in (10, 25, 50):
        raise ValueError("Checkpoint interval must be 10, 25, or 50 miles")

    routes = route_provider(origin, destination, api_key)
    sampled = tuple(sample_checkpoints(route.geometry, interval_miles, departure, route.duration_seconds) for route in routes)
    # Identical coordinates can share a forecast even when their ETAs differ.
    points = tuple(dict.fromkeys(checkpoint.point for route in sampled for checkpoint in route))
    if len(points) > MAX_WEATHER_POINTS:
        raise ValueError("Trip has too many weather checkpoints; choose a wider interval")
    forecasts = []
    for start in range(0, len(points), MAX_POINTS):
        batch = points[start:start + MAX_POINTS]
        results = weather_provider(batch)
        if len(results) != len(batch):
            raise WeatherProviderError("Weather provider returned an invalid response", validation_stage="forecast batch")
        forecasts.extend(results)
    forecasts_by_point = dict(zip(points, forecasts))

    planned = []
    domain_routes = []
    for route, checkpoints in zip(routes, sampled):
        # Geometry-derived IDs do not change if the provider reorders alternatives.
        digest = sha256(repr(route.geometry).encode("utf-8")).hexdigest()[:16]
        route_id = f"route-{digest}"
        enriched = []
        for checkpoint in checkpoints:
            weather = weather_at_eta(forecasts_by_point[checkpoint.point], checkpoint.eta)
            forecast = tuple(
                (hourly_weather, assess_weather(hourly_weather, load_weight_lb))
                for hourly_weather in (
                    weather_at_eta(forecasts_by_point[checkpoint.point], departure + timedelta(hours=hour))
                    for hour in range(49)
                )
            )
            enriched.append(PlannedCheckpoint(checkpoint, weather, assess_weather(weather, load_weight_lb), forecast))
        domain_route = Route(route_id, route.duration_seconds, tuple(
            Checkpoint(item.location.distance_miles, item.assessment) for item in enriched
        ))
        domain_routes.append(domain_route)
        planned.append(PlannedRoute(route, tuple(enriched), summarize_route(domain_route)))

    recommendation = recommend_route(tuple(domain_routes))
    return TripPlan(tuple(planned), recommendation.route.route_id if recommendation else None)
