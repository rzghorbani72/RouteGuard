"""Fetch and normalize hourly forecasts from the Tomorrow.io free API."""

import json
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from math import isfinite
from threading import Lock
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import urlopen

from django.core.cache import cache

from routing.domain.checkpoints import RoutePoint
from routing.domain.risk import Weather
from routing.providers.open_meteo import WeatherProviderError
from routing.providers.provider_cache import cache_key, is_rate_limited, remember_rate_limit

FORECAST_URL = "https://api.tomorrow.io/v4/weather/forecast"
MAX_POINTS = 25
CACHE_SECONDS = 600
logger = logging.getLogger(__name__)
_forecast_lock = Lock()
_next_request_time = 0.0


@dataclass(frozen=True)
class TomorrowForecast:
    hours: tuple[tuple[datetime, Weather], ...]

    def at_eta(self, eta: datetime) -> Weather:
        # Intensities are forecast estimates at hourly timestamps. Use the
        # first available hour at or after ETA, as with the other provider.
        instant = eta.astimezone(timezone.utc)
        if self.hours[0][0] <= instant <= self.hours[-1][0]:
            return next(weather for timestamp, weather in self.hours if timestamp >= instant)
        return Weather(None, None, None)


def _measurement(value: object, *, nonnegative: bool = True) -> float | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not isfinite(value):
        raise ValueError("Invalid measurement")
    if nonnegative and value < 0:
        raise ValueError("Negative measurement")
    return float(value)


def _convert_measurement(value: object, divisor: float) -> float | None:
    number = _measurement(value)
    return None if number is None else number / divisor


def parse_forecast(data: dict) -> TomorrowForecast:
    try:
        hourly = data["timelines"]["hourly"]
        if not isinstance(hourly, list) or not hourly:
            raise ValueError("Missing hourly forecast")
        samples = []
        for item in hourly:
            timestamp = datetime.fromisoformat(item["time"])
            offset = timestamp.utcoffset()
            if offset is None or offset.total_seconds() != 0:
                raise ValueError("Expected UTC forecast time")
            if timestamp.minute or timestamp.second or timestamp.microsecond:
                raise ValueError("Expected hourly forecast time")
            if samples and (timestamp - samples[-1][0]).total_seconds() != 3600:
                raise ValueError("Nonconsecutive forecast hours")
            values = item["values"]
            if not isinstance(values, dict):
                raise ValueError("Missing weather values")
            code = values.get("weatherCode")
            weather = Weather(
                wind_mph=_convert_measurement(values.get("windSpeed"), 0.44704),
                rain_in_per_hour=_convert_measurement(values.get("rainIntensity"), 25.4),
                snow_in_per_hour=_convert_measurement(values.get("snowIntensity"), 25.4),
                visibility_m=_convert_measurement(values.get("visibility"), 0.001),
                weather_code=45 if code in (2000, 2100) else None,
                temperature_c=_measurement(values.get("temperature"), nonnegative=False),
            )
            samples.append((timestamp, weather))
        return TomorrowForecast(tuple(samples))
    except (KeyError, TypeError, ValueError, OverflowError) as exc:
        logger.warning("Tomorrow.io forecast validation failed: error_type=%s", type(exc).__name__)
        raise WeatherProviderError("Tomorrow.io returned an invalid forecast", validation_stage="hourly forecast", provider="tomorrow_io") from None


def _fetch_point(point: RoutePoint, api_key: str, timeout: float) -> TomorrowForecast:
    query = urlencode({"location": f"{point.latitude},{point.longitude}", "timesteps": "1h", "units": "metric", "apikey": api_key})
    try:
        with urlopen(f"{FORECAST_URL}?{query}", timeout=timeout) as response:
            data = json.load(response)
    except HTTPError as exc:
        logger.warning("Tomorrow.io HTTP error: status=%s", exc.code)
        if exc.code == 429:
            remember_rate_limit("tomorrow_io", exc.headers.get("Retry-After") if exc.headers else None, api_key)
        code = "weather_rate_limited" if exc.code == 429 else "weather_http_error"
        raise WeatherProviderError("Could not retrieve Tomorrow.io forecasts", code=code, upstream_status=exc.code, provider="tomorrow_io") from None
    except (URLError, TimeoutError, OSError):
        logger.warning("Tomorrow.io weather request failed")
        raise WeatherProviderError("Could not retrieve Tomorrow.io forecasts", code="weather_network_error", provider="tomorrow_io") from None
    except (json.JSONDecodeError, UnicodeDecodeError):
        logger.warning("Tomorrow.io returned invalid JSON")
        raise WeatherProviderError("Tomorrow.io returned invalid JSON", code="weather_invalid_json", provider="tomorrow_io") from None
    return parse_forecast(data)


def fetch_forecasts(points: tuple[RoutePoint, ...], api_key: str) -> tuple[TomorrowForecast, ...]:
    if len(points) > MAX_POINTS:
        raise ValueError("Tomorrow.io's free plan supports up to 25 checkpoints per trip; choose a wider interval or a shorter trip.")
    with _forecast_lock:
        return _fetch_cached_forecasts(points, api_key)


def _fetch_cached_forecasts(points: tuple[RoutePoint, ...], api_key: str) -> tuple[TomorrowForecast, ...]:
    global _next_request_time
    results = []
    request_deadline = monotonic() + 15
    for point in points:
        key = cache_key("tomorrow-forecast-v1", point)
        forecast = cache.get(key)
        if forecast is None:
            if is_rate_limited("tomorrow_io", api_key):
                raise WeatherProviderError("Tomorrow.io is rate limited", code="weather_rate_limited", upstream_status=429, provider="tomorrow_io")
            sleep(max(0, _next_request_time - monotonic()))
            remaining_seconds = request_deadline - monotonic()
            if remaining_seconds <= 0:
                raise WeatherProviderError("Tomorrow.io forecast requests timed out", code="weather_timeout", provider="tomorrow_io")
            _next_request_time = monotonic() + 0.4
            forecast = _fetch_point(point, api_key, min(5, remaining_seconds))
            cache.set(key, forecast, CACHE_SECONDS)
        results.append(forecast)
    return tuple(results)
