"""Request and normalize Open-Meteo hourly forecasts for route checkpoints."""

import json
import logging
from datetime import datetime, timezone
from math import isfinite
from threading import Lock
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import urlopen

from django.core.cache import cache

from routing.domain.checkpoints import RoutePoint
from routing.domain.risk import Weather
from routing.providers.provider_cache import cache_key, is_rate_limited, remember_rate_limit

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
MAX_POINTS = 100
CACHE_SECONDS = 600
logger = logging.getLogger(__name__)
_forecast_lock = Lock()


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


def _nonnegative_measurement(value: object) -> float | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not isfinite(value) or value < 0:
        raise ValueError("Invalid weather value")
    return float(value)


def weather_at_eta(data: object, eta: datetime) -> Weather:
    """Use the first hourly timestamp at or after ETA (preceding-hour accumulation)."""
    if eta.tzinfo is None or eta.utcoffset() is None:
        raise ValueError("ETA must include a timezone")
    missing_weather = Weather(None, None, None)
    stage = "forecast metadata"
    try:
        if not isinstance(data, dict) or data["utc_offset_seconds"] != 0:
            raise ValueError
        units = data["hourly_units"]
        stage = "required weather units"
        if not isinstance(units, dict):
            raise ValueError
        required_units = {
            "wind_speed_10m": ("mph", "mp/h"),
            "rain": ("mm",),
            "showers": ("mm",),
            "snowfall": ("cm",),
        }
        if any(units.get(name) not in accepted for name, accepted in required_units.items()):
            raise ValueError
        stage = "hourly series"
        hourly = data["hourly"]
        if not isinstance(hourly, dict):
            raise ValueError
        raw_timestamps = hourly["time"]
        measurement_series = [hourly[name] for name in required_units]
        if (
            not isinstance(raw_timestamps, list)
            or not raw_timestamps
            or any(
                not isinstance(series, list) or len(series) != len(raw_timestamps)
                for series in measurement_series
            )
        ):
            raise ValueError
        stage = "hourly timestamps"
        parsed_times = [datetime.fromisoformat(value) for value in raw_timestamps]
        if any(time.tzinfo is not None for time in parsed_times):
            raise ValueError
        timestamps = [time.replace(tzinfo=timezone.utc) for time in parsed_times]
        if any(time.minute or time.second or time.microsecond for time in timestamps):
            raise ValueError
        if any((end - start).total_seconds() != 3600 for start, end in zip(timestamps, timestamps[1:])):
            raise ValueError
        eta_utc = eta.astimezone(timezone.utc)
        # Do not extrapolate to before the first or after the last forecast hour.
        if eta_utc < timestamps[0] or eta_utc > timestamps[-1]:
            return missing_weather
        hour_index = next(index for index, timestamp in enumerate(timestamps) if timestamp >= eta_utc)
        stage = "required weather measurements"
        wind_mph, rain_mm, showers_mm, snow_cm = (
            _nonnegative_measurement(series[hour_index]) for series in measurement_series
        )
        rain_inches = None if rain_mm is None or showers_mm is None else (rain_mm + showers_mm) / 25.4
        optional_measurements = []
        for name, accepted_units in (("visibility", ("m",)), ("weather_code", ("wmo code",))):
            stage = name
            values = hourly.get(name)
            if values is None:
                optional_measurements.append(None)
                continue
            if units.get(name) not in accepted_units or not isinstance(values, list) or len(values) != len(raw_timestamps):
                raise ValueError
            optional_measurements.append(_nonnegative_measurement(values[hour_index]))
        visibility_m, weather_code = optional_measurements
        if weather_code is not None and not weather_code.is_integer():
            raise ValueError
        stage = "temperature_2m"
        temperatures = hourly.get("temperature_2m")
        temperature = None
        if temperatures is not None:
            if units.get("temperature_2m") != "°C" or not isinstance(temperatures, list) or len(temperatures) != len(raw_timestamps):
                raise ValueError
            temperature = temperatures[hour_index]
            if temperature is not None:
                if isinstance(temperature, bool) or not isinstance(temperature, (int, float)) or not isfinite(temperature):
                    raise ValueError
                temperature = float(temperature)
        return Weather(
            wind_mph=wind_mph,
            rain_in_per_hour=rain_inches,
            snow_in_per_hour=None if snow_cm is None else snow_cm / 2.54,
            visibility_m=visibility_m,
            weather_code=None if weather_code is None else int(weather_code),
            temperature_c=temperature,
        )
    except (KeyError, TypeError, ValueError, IndexError, OverflowError) as exc:
        logger.warning("Open-Meteo forecast validation failed: stage=%s error_type=%s", stage, type(exc).__name__)
        raise WeatherProviderError("Weather provider returned an invalid response", validation_stage=stage) from exc


def fetch_forecasts(points: tuple[RoutePoint, ...]) -> tuple[object, ...]:
    """Fetch one bounded batch; responses preserve the requested point order."""
    if not points or len(points) > MAX_POINTS:
        raise ValueError(f"Provide between 1 and {MAX_POINTS} weather points")
    for point in points:
        if not (isfinite(point.latitude) and isfinite(point.longitude) and -90 <= point.latitude <= 90 and -180 <= point.longitude <= 180):
            raise ValueError("Weather coordinates are invalid")
    keys = {point: cache_key("open-meteo-forecast-v1", point) for point in points}
    with _forecast_lock:
        forecasts = cache.get_many(keys.values())
        missing = tuple(point for point, key in keys.items() if key not in forecasts)
        if missing:
            if is_rate_limited("open_meteo"):
                raise WeatherProviderError("Open-Meteo is rate limited", code="weather_rate_limited", upstream_status=429)
            fresh = _fetch_uncached(missing)
            entries = {keys[point]: data for point, data in zip(missing, fresh)}
            cache.set_many(entries, timeout=CACHE_SECONDS)
            forecasts.update(entries)
        return tuple(forecasts[keys[point]] for point in points)


def _fetch_uncached(points: tuple[RoutePoint, ...]) -> tuple[object, ...]:
    query = urlencode({
        "latitude": ",".join(str(point.latitude) for point in points),
        "longitude": ",".join(str(point.longitude) for point in points),
        "hourly": "wind_speed_10m,rain,showers,snowfall,visibility,weather_code,temperature_2m",
        "wind_speed_unit": "mph",
        "temperature_unit": "celsius",
        "precipitation_unit": "mm",
        "timezone": "UTC",
        "forecast_days": "7",
    })
    try:
        with urlopen(f"{FORECAST_URL}?{query}", timeout=15) as response:
            data = json.load(response)
    except HTTPError as exc:
        logger.warning("Open-Meteo HTTP error: status=%s points=%s", exc.code, len(points))
        if exc.code == 429:
            remember_rate_limit("open_meteo", exc.headers.get("Retry-After") if exc.headers else None)
        code = "weather_rate_limited" if exc.code == 429 else "weather_http_error"
        raise WeatherProviderError("Could not retrieve weather forecasts", code=code, upstream_status=exc.code) from None
    except URLError as exc:
        category = "timeout" if isinstance(exc.reason, TimeoutError) else "network error"
        logger.warning("Open-Meteo %s: error_type=%s points=%s", category, type(exc.reason).__name__, len(points))
        code = "weather_timeout" if isinstance(exc.reason, TimeoutError) else "weather_network_error"
        raise WeatherProviderError("Could not retrieve weather forecasts", code=code) from None
    except TimeoutError:
        logger.warning("Open-Meteo timeout: points=%s", len(points))
        raise WeatherProviderError("Could not retrieve weather forecasts", code="weather_timeout") from None
    except OSError as exc:
        logger.warning("Open-Meteo network error: error_type=%s points=%s", type(exc).__name__, len(points))
        raise WeatherProviderError("Could not retrieve weather forecasts", code="weather_network_error") from None
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        logger.warning("Open-Meteo invalid JSON: error_type=%s points=%s", type(exc).__name__, len(points))
        raise WeatherProviderError("Could not retrieve weather forecasts", code="weather_invalid_json") from None
    forecasts = data if isinstance(data, list) else [data]
    if len(forecasts) != len(points) or any(not isinstance(item, dict) for item in forecasts):
        logger.warning("Open-Meteo invalid forecast batch: requested=%s received=%s", len(points), len(forecasts))
        raise WeatherProviderError("Weather provider returned an invalid response", validation_stage="forecast batch")
    return tuple(forecasts)
