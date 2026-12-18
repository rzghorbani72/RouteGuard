"""Request and normalize Open-Meteo hourly forecasts for route checkpoints."""

import json
from datetime import datetime, timezone
from math import isfinite
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import urlopen

from routing.domain.checkpoints import RoutePoint
from routing.domain.risk import Weather

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
MAX_POINTS = 100


class WeatherProviderError(Exception):
    """The weather provider returned an unusable response."""


def _measurement(value: object) -> float | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not isfinite(value) or value < 0:
        raise ValueError("Invalid weather value")
    return float(value)


def weather_at_eta(data: object, eta: datetime) -> Weather:
    """Use the first hourly timestamp at or after ETA (preceding-hour accumulation)."""
    if eta.tzinfo is None or eta.utcoffset() is None:
        raise ValueError("ETA must include a timezone")
    missing = Weather(None, None, None)
    try:
        if not isinstance(data, dict) or data["utc_offset_seconds"] != 0:
            raise ValueError
        units = data["hourly_units"]
        expected = {"wind_speed_10m": ("mph", "mp/h"), "rain": ("mm",), "showers": ("mm",), "snowfall": ("cm",)}
        if any(units.get(name) not in accepted for name, accepted in expected.items()):
            raise ValueError
        hourly = data["hourly"]
        times = hourly["time"]
        fields = [hourly[name] for name in expected]
        if not isinstance(times, list) or not times or any(not isinstance(field, list) or len(field) != len(times) for field in fields):
            raise ValueError
        parsed_times = [datetime.fromisoformat(value) for value in times]
        if any(time.tzinfo is not None for time in parsed_times):
            raise ValueError
        timestamps = [time.replace(tzinfo=timezone.utc) for time in parsed_times]
        if any(time.minute or time.second or time.microsecond for time in timestamps):
            raise ValueError
        if any((end - start).total_seconds() != 3600 for start, end in zip(timestamps, timestamps[1:])):
            raise ValueError
        instant = eta.astimezone(timezone.utc)
        # Do not extrapolate to before the first or after the last forecast hour.
        if instant < timestamps[0] or instant > timestamps[-1]:
            return missing
        index = next(i for i, time in enumerate(timestamps) if time >= instant)
        wind, rain, showers, snow = (_measurement(field[index]) for field in fields)
        total_rain = None if rain is None or showers is None else (rain + showers) / 25.4
        optional = []
        for name, accepted_units in (("visibility", ("m",)), ("weather_code", ("wmo code",))):
            values = hourly.get(name)
            if values is None:
                optional.append(None)
                continue
            if units.get(name) not in accepted_units or not isinstance(values, list) or len(values) != len(times):
                raise ValueError
            optional.append(_measurement(values[index]))
        visibility, code = optional
        if code is not None and not code.is_integer():
            raise ValueError
        temperatures = hourly.get("temperature_2m")
        temperature = None
        if temperatures is not None:
            if units.get("temperature_2m") != "°C" or not isinstance(temperatures, list) or len(temperatures) != len(times):
                raise ValueError
            temperature = temperatures[index]
            if temperature is not None:
                if isinstance(temperature, bool) or not isinstance(temperature, (int, float)) or not isfinite(temperature):
                    raise ValueError
                temperature = float(temperature)
        return Weather(wind, total_rain, None if snow is None else snow / 2.54, visibility, None if code is None else int(code), temperature)
    except (KeyError, TypeError, ValueError, IndexError, OverflowError) as exc:
        raise WeatherProviderError("Weather provider returned an invalid response") from exc


def fetch_forecasts(points: tuple[RoutePoint, ...]) -> tuple[object, ...]:
    """Fetch one bounded batch; responses preserve the requested point order."""
    if not points or len(points) > MAX_POINTS:
        raise ValueError(f"Provide between 1 and {MAX_POINTS} weather points")
    for point in points:
        if not (isfinite(point.latitude) and isfinite(point.longitude) and -90 <= point.latitude <= 90 and -180 <= point.longitude <= 180):
            raise ValueError("Weather coordinates are invalid")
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
    except (URLError, TimeoutError, OSError, json.JSONDecodeError, UnicodeDecodeError):
        raise WeatherProviderError("Could not retrieve weather forecasts") from None
    forecasts = data if isinstance(data, list) else [data]
    if len(forecasts) != len(points) or any(not isinstance(item, dict) for item in forecasts):
        raise WeatherProviderError("Weather provider returned an invalid response")
    return tuple(forecasts)
