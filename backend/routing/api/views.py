import os
from datetime import datetime, timezone
from threading import Lock
from typing import TypedDict, cast

from django.core.cache import caches

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from routing.api.representations import serialize_trip_plan
from routing.api.serializers import CoordinateSerializer, PlanRequestSerializer
from routing.domain.checkpoints import RoutePoint
from routing.providers.graphhopper import RoutingProviderError
from routing.providers.geocoding import GeocodingProviderError, reverse_geocode
from routing.providers.open_meteo import WeatherProviderError
from routing.providers.provider_cache import cache_key
from routing.services import plan_trip

_plan_lock = Lock()


def rate_limit_response(provider: str, code: str) -> Response:
    names = {"open_meteo": "Open-Meteo", "tomorrow_io": "Tomorrow.io", "graphhopper": "GraphHopper"}
    return Response({
        "detail": f"{names[provider]} has reached its request limit (HTTP 429). Please try again later.",
        "code": code,
        "provider": provider,
        "upstream_status": 429,
    }, status=status.HTTP_429_TOO_MANY_REQUESTS)


class CoordinateData(TypedDict):
    latitude: float
    longitude: float


class ValidatedPlanRequest(TypedDict):
    origin: CoordinateData
    destination: CoordinateData
    departure_at: datetime
    load_weight_lb: float
    sample_interval_miles: int


def _get_or_create_trip_plan(data: ValidatedPlanRequest, routing_api_key: str) -> dict:
    origin = RoutePoint(**data["origin"])
    destination = RoutePoint(**data["destination"])
    departure = data["departure_at"].astimezone(timezone.utc)
    load_weight_lb = data["load_weight_lb"]
    interval_miles = data["sample_interval_miles"]
    query_key = cache_key(
        "trip-plan-v1",
        origin,
        destination,
        departure,
        load_weight_lb,
        interval_miles,
        routing_api_key,
        os.environ.get("TOMORROW_IO_API_KEY", "").strip(),
    )
    plan_cache = caches["trip_plans"]
    # Check and populate the cache before another request can plan a trip.
    with _plan_lock:
        payload = plan_cache.get(query_key)
        if payload is None:
            plan = plan_trip(
                origin, destination, departure, load_weight_lb, interval_miles, routing_api_key
            )
            payload = serialize_trip_plan(plan)
            plan_cache.set(query_key, payload)
    return payload


class TripPlanView(APIView):
    def post(self, request):
        serializer = PlanRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        routing_api_key = os.environ.get("GRAPHOPPER_API_KEY", "")
        if not routing_api_key:
            return Response({"detail": "Routing provider is not configured."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        # DRF validates these fields at runtime, but its type stubs do not
        # describe the shape of validated_data for this serializer.
        data = cast(ValidatedPlanRequest, serializer.validated_data)
        try:
            payload = _get_or_create_trip_plan(data, routing_api_key)
        except RoutingProviderError as error:
            if error.upstream_status == 429:
                return rate_limit_response("graphhopper", "routing_rate_limited")
            return Response({"detail": "The routing provider is unavailable or returned invalid data."}, status=status.HTTP_502_BAD_GATEWAY)
        except WeatherProviderError as error:
            if error.upstream_status == 429:
                return rate_limit_response(error.provider, error.code)
            return Response({
                "detail": "The weather provider is unavailable or returned invalid data.",
                "code": error.code,
                "provider": error.provider,
                "upstream_status": error.upstream_status,
                "validation_stage": error.validation_stage,
            }, status=status.HTTP_502_BAD_GATEWAY)
        except ValueError as error:
            return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(payload)


class ReverseGeocodeView(APIView):
    def get(self, request):
        serializer = CoordinateSerializer(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        geocoding_api_key = os.environ.get("GRAPHOPPER_API_KEY", "")
        if not geocoding_api_key:
            return Response({"detail": "Geocoding provider is not configured."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        data = cast(CoordinateData, serializer.validated_data)
        try:
            name = reverse_geocode(RoutePoint(**data), geocoding_api_key)
        except GeocodingProviderError as error:
            if error.upstream_status == 429:
                return rate_limit_response("graphhopper", "geocoding_rate_limited")
            return Response({"detail": "Place lookup is unavailable."}, status=status.HTTP_502_BAD_GATEWAY)
        return Response({"name": name})
