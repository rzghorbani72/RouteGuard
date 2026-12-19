import os
from datetime import datetime, timezone
from typing import TypedDict, cast

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from routing.api.representations import serialize_trip_plan
from routing.api.serializers import CoordinateSerializer, PlanRequestSerializer
from routing.domain.checkpoints import RoutePoint
from routing.providers.graphhopper import RoutingProviderError
from routing.providers.geocoding import GeocodingProviderError, reverse_geocode
from routing.providers.weather import WeatherProviderError
from routing.services import plan_trip


class CoordinateData(TypedDict):
    latitude: float
    longitude: float


class ValidatedPlanRequest(TypedDict):
    origin: CoordinateData
    destination: CoordinateData
    departure_at: datetime
    load_weight_lb: float
    sample_interval_miles: int


def rate_limit_response(provider: str, code: str, upstream_status: int | None = 429) -> Response:
    names = {"open_meteo": "Open-Meteo", "tomorrow_io": "Tomorrow.io", "weatherapi": "WeatherAPI", "graphhopper": "GraphHopper"}
    return Response({
        "detail": f"{names[provider]} has reached its request limit (HTTP 429). Please try again later.",
        "code": code,
        "provider": provider,
        "upstream_status": upstream_status,
    }, status=status.HTTP_429_TOO_MANY_REQUESTS)


class TripPlanView(APIView):
    def post(self, request):
        serializer = PlanRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        routing_api_key = os.environ.get("GRAPHOPPER_API_KEY", "")
        if not routing_api_key:
            return Response({"detail": "Routing provider is not configured."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        data = cast(ValidatedPlanRequest, serializer.validated_data)
        try:
            plan = plan_trip(
                RoutePoint(**data["origin"]),
                RoutePoint(**data["destination"]),
                data["departure_at"].astimezone(timezone.utc),
                data["load_weight_lb"],
                data["sample_interval_miles"],
                routing_api_key,
            )
        except RoutingProviderError as error:
            if error.upstream_status == 429:
                return rate_limit_response("graphhopper", "routing_rate_limited")
            return Response({"detail": "The routing provider is unavailable or returned invalid data."}, status=status.HTTP_502_BAD_GATEWAY)
        except WeatherProviderError as error:
            if error.code == "weather_rate_limited" or error.upstream_status == 429:
                return rate_limit_response(error.provider, error.code, error.upstream_status)
            return Response({
                "detail": "The weather provider is unavailable or returned invalid data.",
                "code": error.code,
                "provider": error.provider,
                "upstream_status": error.upstream_status,
                "validation_stage": error.validation_stage,
            }, status=status.HTTP_502_BAD_GATEWAY)
        except ValueError as error:
            return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(serialize_trip_plan(plan))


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
