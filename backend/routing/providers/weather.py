"""Common hourly forecast format used by the weather providers."""

from dataclasses import dataclass
from datetime import datetime, timezone
from math import isfinite

from routing.domain.risk import Weather


@dataclass(frozen=True)
class Forecast:
    hours: tuple[tuple[datetime, Weather], ...]
    source: str

    def at_eta(self, eta: datetime) -> Weather:
        """Use the first forecast hour at or after ETA, within available coverage."""
        if eta.utcoffset() is None:
            raise ValueError("ETA must include a timezone")
        instant = eta.astimezone(timezone.utc)
        if self.hours[0][0] <= instant <= self.hours[-1][0]:
            return next(weather for timestamp, weather in self.hours if timestamp >= instant)
        return Weather(None, None, None)


class WeatherProviderError(Exception):
    """The weather provider returned an unusable response."""

    def __init__(
        self, message: str, *, code: str = "weather_invalid_forecast",
        upstream_status: int | None = None, validation_stage: str | None = None,
        provider: str = "open_meteo",
    ):
        super().__init__(message)
        self.code = code
        self.upstream_status = upstream_status
        self.validation_stage = validation_stage
        self.provider = provider


def measurement(value: object, *, nonnegative: bool = True) -> float | None:
    """Reject invalid values and preserve missing measurements."""
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not isfinite(value):
        raise ValueError("Invalid measurement")
    if nonnegative and value < 0:
        raise ValueError("Negative measurement")
    return float(value)
