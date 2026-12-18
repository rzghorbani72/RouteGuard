from dataclasses import dataclass
from enum import IntEnum
from math import isfinite


class Risk(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4


@dataclass(frozen=True)
class Weather:
    wind_mph: float | None
    rain_in_per_hour: float | None
    snow_in_per_hour: float | None
    visibility_m: float | None = None
    weather_code: int | None = None
    temperature_c: float | None = None


@dataclass(frozen=True)
class RiskAssessment:
    risk: Risk | None
    reasons: tuple[str, ...]
    missing: tuple[str, ...]


def _wind_risk(wind_mph: float, load_weight_lb: float) -> Risk:
    if wind_mph >= 55:
        return Risk.NO_TRAVEL
    if wind_mph >= 45:
        return Risk.NO_TRAVEL if load_weight_lb > 30000 else Risk.SEVERE
    if wind_mph >= 35:
        return Risk.SEVERE if load_weight_lb > 40000 else Risk.HIGH
    if wind_mph >= 25:
        return Risk.MODERATE
    return Risk.LOW


def _precipitation_risk(
    amount: float,
    moderate_at: float,
    high_at: float,
    severe_at: float,
    no_travel_above: float,
) -> Risk:
    if amount > no_travel_above:
        return Risk.NO_TRAVEL
    if amount >= severe_at:
        return Risk.SEVERE
    if amount >= high_at:
        return Risk.HIGH
    if amount >= moderate_at:
        return Risk.MODERATE
    return Risk.LOW


def assess_weather(weather: Weather, load_weight_lb: float) -> RiskAssessment:
    if not isfinite(load_weight_lb) or load_weight_lb < 0:
        raise ValueError("Load weight must be a non-negative finite number")

    measurements = (
        ("wind", weather.wind_mph),
        ("rain", weather.rain_in_per_hour),
        ("snow", weather.snow_in_per_hour),
    )
    for name, value in measurements:
        if value is not None and (not isfinite(value) or value < 0):
            raise ValueError(f"{name} must be a non-negative finite number")

    missing = tuple(name for name, value in measurements if value is None)
    hazards: list[tuple[Risk, str]] = []
    wind = weather.wind_mph
    if wind is not None:
        hazards.append((_wind_risk(wind, load_weight_lb), "wind and load"))
    for name, value, thresholds in (
        ("rain", weather.rain_in_per_hour, (0.10, 0.25, 0.50, 1.00)),
        ("snow", weather.snow_in_per_hour, (0.5, 1.0, 2.0, 3.0)),
    ):
        if value is not None:
            hazards.append((_precipitation_risk(value, *thresholds), name))

    highest = max((risk for risk, _ in hazards), default=None)
    reasons = tuple(name for risk, name in hazards if risk == highest)
    return RiskAssessment(highest, reasons, missing)
