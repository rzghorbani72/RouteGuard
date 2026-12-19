from dataclasses import dataclass
from math import isfinite

from .risk import Risk, RiskAssessment


@dataclass(frozen=True)
class Checkpoint:
    distance_miles: float
    assessment: RiskAssessment


@dataclass(frozen=True)
class Route:
    route_id: str
    duration_seconds: float
    checkpoints: tuple[Checkpoint, ...]


@dataclass(frozen=True)
class RouteSummary:
    route: Route
    miles_by_risk: tuple[float, ...]
    average_risk: float | None
    eligible: bool


def summarize_route(route: Route) -> RouteSummary:
    if not route.route_id or not isfinite(route.duration_seconds) or route.duration_seconds <= 0:
        raise ValueError("A route needs an ID and a positive finite duration")
    if len(route.checkpoints) < 2 or route.checkpoints[0].distance_miles != 0:
        raise ValueError("A route needs at least two checkpoints starting at zero")
    distances = [point.distance_miles for point in route.checkpoints]
    if any(not isfinite(distance) or distance < 0 for distance in distances):
        raise ValueError("Checkpoint distances must be non-negative and finite")
    if any(end <= start for start, end in zip(distances, distances[1:])):
        raise ValueError("Checkpoint distances must increase")

    miles_by_risk = [0.0] * len(Risk)
    has_complete_weather = True
    for start, end in zip(route.checkpoints, route.checkpoints[1:]):
        if start.assessment.missing or end.assessment.missing or start.assessment.risk is None or end.assessment.risk is None:
            has_complete_weather = False
            continue
        risk = max(start.assessment.risk, end.assessment.risk)
        miles_by_risk[risk] += end.distance_miles - start.distance_miles
    average_risk = None
    if has_complete_weather:
        average_risk = sum(
            risk * distance for risk, distance in enumerate(miles_by_risk)
        ) / distances[-1]
    return RouteSummary(
        route=route,
        miles_by_risk=tuple(miles_by_risk),
        average_risk=average_risk,
        eligible=has_complete_weather and miles_by_risk[Risk.NO_TRAVEL] == 0,
    )


def recommend_route(routes: tuple[Route, ...]) -> RouteSummary | None:
    return select_recommended_route(tuple(summarize_route(route) for route in routes))


def select_recommended_route(summaries: tuple[RouteSummary, ...]) -> RouteSummary | None:
    """Rank eligible summaries using the assessment's priority order."""
    eligible = [summary for summary in summaries if summary.eligible]
    return min(
        eligible,
        key=lambda summary: (
            summary.miles_by_risk[Risk.SEVERE],
            summary.miles_by_risk[Risk.HIGH],
            summary.average_risk,
            summary.route.duration_seconds,
            summary.route.route_id,
        ),
        default=None,
    )
