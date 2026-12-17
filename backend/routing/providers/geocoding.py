"""Reverse geocoding through the existing GraphHopper account."""

import json
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import urlopen

from routing.domain.checkpoints import RoutePoint


class GeocodingProviderError(Exception):
    """The provider could not return a usable place name."""


def reverse_geocode(point: RoutePoint, api_key: str) -> str | None:
    query = urlencode({"point": f"{point.latitude},{point.longitude}", "reverse": "true", "limit": 1, "locale": "en", "key": api_key})
    try:
        with urlopen(f"https://graphhopper.com/api/1/geocode?{query}", timeout=10) as response:
            data = json.load(response)
        if not isinstance(data, dict) or not isinstance(data.get("hits"), list):
            raise ValueError
        if not data["hits"]:
            return None
        hit = data["hits"][0]
        if not isinstance(hit, dict):
            raise ValueError
        parts = []
        for field in ("name", "city", "state", "country"):
            value = hit.get(field)
            if isinstance(value, str) and value.strip() and value.strip() not in parts:
                parts.append(value.strip())
        return ", ".join(parts) or None
    except (URLError, TimeoutError, OSError, json.JSONDecodeError, UnicodeDecodeError, ValueError):
        raise GeocodingProviderError("Could not look up the selected location") from None
