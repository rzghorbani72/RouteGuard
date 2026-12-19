"""Fetch and normalize WeatherAPI.com hourly forecasts."""

import json
import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from threading import Lock
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import urlopen

from django.core.cache import cache

from routing.domain.checkpoints import RoutePoint
from routing.domain.risk import Weather
from routing.providers.provider_cache import cache_key, is_rate_limited, remember_rate_limit
from routing.providers.weather import Forecast, WeatherProviderError, measurement

FORECAST_URL = "https://api.weatherapi.com/v1/forecast.json"
CACHE_SECONDS = 600
PROVIDER = "weatherapi"
FOG_CODES = {1030, 1135, 1147}
SNOW_CODES = {1066, 1114, 1117, 1210, 1213, 1216, 1219, 1222, 1225, 1255, 1258, 1279, 1282}
MIXED_OR_ICE_CODES = {1069, 1072, 1168, 1171, 1198, 1201, 1204, 1207, 1237, 1249, 1252, 1261, 1264}

logger = logging.getLogger(__name__)
_forecast_lock = Lock()
_request_lock = Lock()
_next_request_time = 0.0


def _rain_amount(hour: dict, snow: float | None, code: int | None) -> float | None:
    # Total liquid-equivalent precipitation includes snowfall and freezing precipitation.
    precipitation = measurement(hour.get("precip_mm"))
    if precipitation is None or precipitation == 0:
        return precipitation
    if code in SNOW_CODES and hour.get("will_it_rain") == 0:
        return 0.0
    if snow == 0 and code not in SNOW_CODES and code not in MIXED_OR_ICE_CODES:
        return round(precipitation / 25.4, 12)
    return None


def parse_forecast(data: dict) -> Forecast:
    try:
        days = data["forecast"]["forecastday"]
        if not isinstance(days, list) or not days:
            raise ValueError("Missing forecast days")
        samples = []
        for day in days:
            hourly = day["hour"]
            if not isinstance(hourly, list) or not hourly:
                raise ValueError("Missing hourly forecast")
            for hour in hourly:
                epoch = hour["time_epoch"]
                if type(epoch) is not int:
                    raise ValueError("Invalid epoch")
                timestamp = datetime.fromtimestamp(epoch, timezone.utc)
                if samples and (timestamp - samples[-1][0]).total_seconds() != 3600:
                    raise ValueError("Nonconsecutive forecast hours")
                code = (hour.get("condition") or {}).get("code")
                if code is not None and type(code) is not int:
                    raise ValueError("Invalid condition code")
                snow = measurement(hour.get("snow_cm"))
                visibility = measurement(hour.get("vis_km"))
                weather = Weather(
                    wind_mph=measurement(hour.get("wind_mph")),
                    rain_in_per_hour=_rain_amount(hour, snow, code),
                    snow_in_per_hour=None if snow is None else round(snow / 2.54, 12),
                    visibility_m=None if visibility is None else visibility * 1000,
                    weather_code=48 if code == 1147 else 45 if code in FOG_CODES else None,
                    temperature_c=measurement(hour.get("temp_c"), nonnegative=False),
                )
                samples.append((timestamp, weather))
        return Forecast(tuple(samples), source=PROVIDER)
    except (AttributeError, KeyError, TypeError, ValueError, OverflowError, OSError) as exc:
        logger.warning("WeatherAPI forecast validation failed: error_type=%s", type(exc).__name__)
        raise WeatherProviderError("WeatherAPI returned an invalid forecast", validation_stage="hourly forecast", provider=PROVIDER) from None


def _fetch_point(point: RoutePoint, api_key: str, deadline: float) -> Forecast:
    global _next_request_time
    # Pace request starts below the free plan's 10 requests/second limit.
    with _request_lock:
        sleep(max(0, _next_request_time - monotonic()))
        if is_rate_limited(PROVIDER, api_key):
            raise WeatherProviderError("WeatherAPI is rate limited", code="weather_rate_limited", provider=PROVIDER)
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise WeatherProviderError("WeatherAPI forecast requests timed out", code="weather_timeout", provider=PROVIDER)
        _next_request_time = monotonic() + 0.125

    query = urlencode({
        "key": api_key, "q": f"{point.latitude},{point.longitude}",
        "days": 3, "aqi": "no", "alerts": "no",
    })
    try:
        with urlopen(f"{FORECAST_URL}?{query}", timeout=min(5, remaining)) as response:
            data = json.load(response)
    except HTTPError as exc:
        quota_exceeded = False
        if exc.code == 403:
            try:
                quota_exceeded = json.load(exc)["error"]["code"] in (2007, 2011)
            except (KeyError, TypeError, ValueError, OSError):
                pass
        rate_limited = exc.code == 429 or quota_exceeded
        if rate_limited:
            retry_after = exc.headers.get("Retry-After") if exc.headers else None
            remember_rate_limit(PROVIDER, retry_after or ("600" if quota_exceeded else None), api_key)
        logger.warning("WeatherAPI HTTP error: status=%s", exc.code)
        code = "weather_rate_limited" if rate_limited else "weather_http_error"
        raise WeatherProviderError("Could not retrieve WeatherAPI forecasts", code=code, upstream_status=exc.code, provider=PROVIDER) from None
    except (URLError, TimeoutError, OSError) as exc:
        logger.warning("WeatherAPI request failed: error_type=%s", type(exc).__name__)
        raise WeatherProviderError("Could not retrieve WeatherAPI forecasts", code="weather_network_error", provider=PROVIDER) from None
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise WeatherProviderError("WeatherAPI returned invalid JSON", code="weather_invalid_json", provider=PROVIDER) from None
    return parse_forecast(data)


def fetch_forecasts(points: tuple[RoutePoint, ...], api_key: str) -> tuple[Forecast, ...]:
    keys = {point: cache_key("weatherapi-forecast-v1", point) for point in points}
    with _forecast_lock:
        forecasts = cache.get_many(keys.values())
        missing = [point for point, key in keys.items() if key not in forecasts]
        if missing:
            deadline = monotonic() + 20
            with ThreadPoolExecutor(max_workers=5) as executor:
                requests = {executor.submit(_fetch_point, point, api_key, deadline): point for point in missing}
                try:
                    for request in as_completed(requests):
                        key = keys[requests[request]]
                        forecast = request.result()
                        cache.set(key, forecast, CACHE_SECONDS)
                        forecasts[key] = forecast
                except WeatherProviderError:
                    for request in requests:
                        request.cancel()
                    raise
        return tuple(forecasts[keys[point]] for point in points)
