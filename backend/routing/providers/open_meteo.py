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
from routing.providers.weather import Forecast, WeatherProviderError, measurement

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
MAX_POINTS = 100
CACHE_SECONDS = 600
logger = logging.getLogger(__name__)
_forecast_lock = Lock()


def parse_forecast(data: object) -> Forecast:
    """Validate and normalize hourly forecasts at the provider boundary."""
    stage = "forecast metadata"
    try:
        if not isinstance(data, dict) or data["utc_offset_seconds"] != 0:
            raise ValueError
        stage = "required weather units"
        units = data["hourly_units"]
        required_units = {
            "wind_speed_10m": ("mph", "mp/h"),
            "rain": ("mm",),
            "showers": ("mm",),
            "snowfall": ("cm",),
        }
        if not isinstance(units, dict) or any(units.get(name) not in accepted for name, accepted in required_units.items()):
            raise ValueError
        stage = "hourly timestamps"
        hourly = data["hourly"]
        raw_timestamps = hourly["time"]
        if not isinstance(raw_timestamps, list) or not raw_timestamps:
            raise ValueError
        timestamps = []
        for value in raw_timestamps:
            timestamp = datetime.fromisoformat(value)
            if timestamp.tzinfo is not None or timestamp.minute or timestamp.second or timestamp.microsecond:
                raise ValueError
            timestamps.append(timestamp.replace(tzinfo=timezone.utc))
        if any((end - start).total_seconds() != 3600 for start, end in zip(timestamps, timestamps[1:])):
            raise ValueError

        stage = "hourly series"
        measurements = []
        for name in required_units:
            values = hourly[name]
            if not isinstance(values, list) or len(values) != len(timestamps):
                raise ValueError
            measurements.append([measurement(value) for value in values])

        for name, unit in (("visibility", "m"), ("weather_code", "wmo code"), ("temperature_2m", "°C")):
            stage = name
            values = hourly.get(name)
            if values is None:
                measurements.append([None] * len(timestamps))
                continue
            if units.get(name) != unit or not isinstance(values, list) or len(values) != len(timestamps):
                raise ValueError
            measurements.append([measurement(value, nonnegative=name != "temperature_2m") for value in values])

        stage = "weather measurements"
        hours = []
        for timestamp, wind, rain, showers, snow, visibility, code, temperature in zip(timestamps, *measurements):
            if code is not None and not code.is_integer():
                raise ValueError
            weather = Weather(
                wind_mph=wind,
                rain_in_per_hour=None if rain is None or showers is None else (rain + showers) / 25.4,
                snow_in_per_hour=None if snow is None else snow / 2.54,
                visibility_m=visibility,
                weather_code=None if code is None else int(code),
                temperature_c=temperature,
            )
            hours.append((timestamp, weather))
        return Forecast(tuple(hours), source="open_meteo")
    except (KeyError, TypeError, ValueError, IndexError, OverflowError) as exc:
        logger.warning("Open-Meteo forecast validation failed: stage=%s error_type=%s", stage, type(exc).__name__)
        raise WeatherProviderError("Weather provider returned an invalid response", validation_stage=stage) from exc


def fetch_forecasts(points: tuple[RoutePoint, ...]) -> tuple[Forecast, ...]:
    """Fetch one bounded batch; responses preserve the requested point order."""
    if not points or len(points) > MAX_POINTS:
        raise ValueError(f"Provide between 1 and {MAX_POINTS} weather points")
    for point in points:
        if not (isfinite(point.latitude) and isfinite(point.longitude) and -90 <= point.latitude <= 90 and -180 <= point.longitude <= 180):
            raise ValueError("Weather coordinates are invalid")
    keys = {point: cache_key("open-meteo-forecast-v2", point) for point in points}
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


def _fetch_uncached(points: tuple[RoutePoint, ...]) -> tuple[Forecast, ...]:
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
    return tuple(parse_forecast(forecast) for forecast in forecasts)
