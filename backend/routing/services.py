"""Coordinate route planning without coupling domain calculations to HTTP views."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import partial
from hashlib import sha256
from math import isfinite
from os import environ
from typing import Callable

from routing.domain.checkpoints import (
    SUPPORTED_INTERVALS,
    RoutePoint,
    SampledCheckpoint,
    sample_checkpoints,
)
from routing.domain.recommendation import (
    Checkpoint,
    Route,
    RouteSummary,
    select_recommended_route,
    summarize_route,
)
from routing.domain.risk import RiskAssessment, Weather, assess_weather
from routing.providers.graphhopper import ProviderRoute, fetch_routes
from routing.providers.open_meteo import (
    MAX_POINTS as OPEN_METEO_BATCH_SIZE,
    WeatherProviderError,
    fetch_forecasts,
    weather_at_eta,
)
from routing.providers.tomorrow import TomorrowForecast, fetch_forecasts as fetch_tomorrow_forecasts

# Bound provider requests and processing even for exceptionally long trips.
MAX_WEATHER_POINTS = 300
FORECAST_HORIZON_HOURS = 48

RouteProvider = Callable[[RoutePoint, RoutePoint, str], tuple[ProviderRoute, ...]]
WeatherProvider = Callable[[tuple[RoutePoint, ...]], tuple[object, ...]]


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
    weather_source: str = "open_meteo"


def _weather_at_time(forecast: object, timestamp: datetime) -> Weather:
    if isinstance(forecast, TomorrowForecast):
        return forecast.at_eta(timestamp)
    return weather_at_eta(forecast, timestamp)


def _validate_trip_inputs(
    departure: datetime,
    load_weight_lb: float,
    interval_miles: int,
    current_time: datetime,
) -> None:
    if any(time.utcoffset() is None for time in (departure, current_time)):
        raise ValueError("Departure and current time must include a timezone")
    if departure < current_time:
        raise ValueError("Departure must not be in the past")
    if not isfinite(load_weight_lb) or load_weight_lb < 0:
        raise ValueError("Load weight must be non-negative and finite")
    if interval_miles not in SUPPORTED_INTERVALS:
        raise ValueError("Checkpoint interval must be 10, 25, or 50 miles")


def _configured_weather_provider() -> WeatherProvider:
    tomorrow_api_key = environ.get("TOMORROW_IO_API_KEY", "").strip()
    if tomorrow_api_key:
        return partial(fetch_tomorrow_forecasts, api_key=tomorrow_api_key)
    return fetch_forecasts


def _fetch_checkpoint_forecasts(
    checkpoints_by_route: tuple[tuple[SampledCheckpoint, ...], ...],
    weather_provider: WeatherProvider,
) -> dict[RoutePoint, object]:
    # Identical coordinates can share a forecast even when their ETAs differ.
    unique_points = tuple(dict.fromkeys(
        checkpoint.point
        for checkpoints in checkpoints_by_route
        for checkpoint in checkpoints
    ))
    if len(unique_points) > MAX_WEATHER_POINTS:
        raise ValueError("Trip has too many weather checkpoints; choose a wider interval")

    forecasts_by_point = {}
    for batch_start in range(0, len(unique_points), OPEN_METEO_BATCH_SIZE):
        batch = unique_points[batch_start:batch_start + OPEN_METEO_BATCH_SIZE]
        batch_forecasts = weather_provider(batch)
        if len(batch_forecasts) != len(batch):
            raise WeatherProviderError(
                "Weather provider returned an invalid response",
                validation_stage="forecast batch",
            )
        forecasts_by_point.update(zip(batch, batch_forecasts))
    return forecasts_by_point


def _assess_checkpoint(
    checkpoint: SampledCheckpoint,
    provider_forecast: object,
    departure: datetime,
    load_weight_lb: float,
) -> PlannedCheckpoint:
    arrival_weather = _weather_at_time(provider_forecast, checkpoint.eta)
    hourly_assessments = []
    for forecast_hour in range(FORECAST_HORIZON_HOURS + 1):
        forecast_time = departure + timedelta(hours=forecast_hour)
        weather = _weather_at_time(provider_forecast, forecast_time)
        hourly_assessments.append((weather, assess_weather(weather, load_weight_lb)))

    return PlannedCheckpoint(
        location=checkpoint,
        weather=arrival_weather,
        assessment=assess_weather(arrival_weather, load_weight_lb),
        forecast=tuple(hourly_assessments),
    )


def _assess_route(
    provider_route: ProviderRoute,
    sampled_checkpoints: tuple[SampledCheckpoint, ...],
    forecasts_by_point: dict[RoutePoint, object],
    departure: datetime,
    load_weight_lb: float,
) -> PlannedRoute:
    checkpoints = tuple(
        _assess_checkpoint(
            checkpoint, forecasts_by_point[checkpoint.point], departure, load_weight_lb
        )
        for checkpoint in sampled_checkpoints
    )
    # Geometry-derived IDs do not change if the provider reorders alternatives.
    geometry_digest = sha256(repr(provider_route.geometry).encode("utf-8")).hexdigest()[:16]
    assessed_route = Route(
        route_id=f"route-{geometry_digest}",
        duration_seconds=provider_route.duration_seconds,
        checkpoints=tuple(
            Checkpoint(checkpoint.location.distance_miles, checkpoint.assessment)
            for checkpoint in checkpoints
        ),
    )
    return PlannedRoute(provider_route, checkpoints, summarize_route(assessed_route))


def plan_trip(
    origin: RoutePoint,
    destination: RoutePoint,
    departure: datetime,
    load_weight_lb: float,
    interval_miles: int,
    api_key: str,
    *,
    route_provider: RouteProvider = fetch_routes,
    weather_provider: WeatherProvider | None = None,
    now: datetime | None = None,
) -> TripPlan:
    """Fetch alternatives, assess checkpoint weather, and recommend a route."""
    current_time = datetime.now(timezone.utc) if now is None else now
    _validate_trip_inputs(departure, load_weight_lb, interval_miles, current_time)

    provider_routes = route_provider(origin, destination, api_key)
    checkpoints_by_route = tuple(
        sample_checkpoints(route.geometry, interval_miles, departure, route.duration_seconds)
        for route in provider_routes
    )
    fetch_weather = _configured_weather_provider() if weather_provider is None else weather_provider
    forecasts_by_point = _fetch_checkpoint_forecasts(checkpoints_by_route, fetch_weather)
    planned_routes = tuple(
        _assess_route(route, checkpoints, forecasts_by_point, departure, load_weight_lb)
        for route, checkpoints in zip(provider_routes, checkpoints_by_route)
    )

    recommendation = select_recommended_route(tuple(route.summary for route in planned_routes))
    first_forecast = next(iter(forecasts_by_point.values()), None)
    weather_source = "tomorrow_io" if isinstance(first_forecast, TomorrowForecast) else "open_meteo"
    return TripPlan(
        routes=planned_routes,
        recommended_route_id=recommendation.route.route_id if recommendation else None,
        weather_source=weather_source,
    )
