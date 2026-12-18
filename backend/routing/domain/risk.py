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
        risk = Risk(sum(wind >= threshold for threshold in (25, 35, 45, 55)))
        if 45 <= wind < 55 and load_weight_lb > 30000:
            risk = Risk.NO_TRAVEL
        elif 35 <= wind < 45 and load_weight_lb > 40000:
            risk = Risk.SEVERE
        hazards.append((risk, "wind and load"))
    for name, value, thresholds in (
        ("rain", weather.rain_in_per_hour, (0.10, 0.25, 0.50, 1.00)),
        ("snow", weather.snow_in_per_hour, (0.5, 1.0, 2.0, 3.0)),
    ):
        if value is not None:
            moderate, high, severe, no_travel = thresholds
            risk = Risk(sum((value >= moderate, value >= high, value >= severe, value > no_travel)))
            hazards.append((risk, name))

    highest = max((risk for risk, _ in hazards), default=None)
    reasons = tuple(name for risk, name in hazards if risk == highest)
    return RiskAssessment(highest, reasons, missing)
