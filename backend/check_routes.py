"""Check real GraphHopper alternatives for the project's demonstration trip."""

import os
import sys
from datetime import datetime, timezone

import django

from routing.domain.checkpoints import RoutePoint, sample_checkpoints
from routing.providers.graphhopper import RoutingProviderError, fetch_routes


def main() -> int:
    key = os.environ.get("GRAPHOPPER_API_KEY", "")
    if not key:
        print("Set GRAPHOPPER_API_KEY before running this check.")
        return 1
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    os.environ.setdefault("DJANGO_DEBUG", "1")
    django.setup()
    try:
        routes = fetch_routes(RoutePoint(41.8781, -87.6298), RoutePoint(42.3314, -83.0458), key)
        print(f"GraphHopper returned {len(routes)} route(s) for Chicago to Detroit.")
        for number, route in enumerate(routes, 1):
            checkpoints = sample_checkpoints(route.geometry, 25, datetime.now(timezone.utc), route.duration_seconds)
            print(f"Route {number}: {route.distance_miles:.1f} miles, {route.duration_seconds / 3600:.1f} hours, {len(checkpoints)} checkpoints")
        if len(routes) < 3:
            print("Fewer than three distinct routes were returned; a fallback is still needed.")
        return 0
    except (RoutingProviderError, ValueError) as error:
        print(f"Route check failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
