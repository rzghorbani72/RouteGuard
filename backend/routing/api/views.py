import os
from datetime import datetime
from typing import TypedDict, cast

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from routing.api.representations import plan_data
from routing.api.serializers import CoordinateSerializer, PlanRequestSerializer
from routing.domain.checkpoints import RoutePoint
from routing.providers.graphhopper import RoutingProviderError
from routing.providers.geocoding import GeocodingProviderError, reverse_geocode
from routing.providers.open_meteo import WeatherProviderError
from routing.services import plan_trip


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


class PlanData(TypedDict):
    origin: CoordinateData
    destination: CoordinateData
    departure_at: datetime
    load_weight_lb: float
    sample_interval_miles: int


class PlanView(APIView):
    def post(self, request):
        serializer = PlanRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        key = os.environ.get("GRAPHOPPER_API_KEY", "")
        if not key:
            return Response({"detail": "Routing provider is not configured."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        # DRF validates these fields at runtime, but its type stubs do not
        # describe the shape of validated_data for this serializer.
        data = cast(PlanData, serializer.validated_data)
        try:
            plan = plan_trip(
                RoutePoint(**data["origin"]), RoutePoint(**data["destination"]),
                data["departure_at"], data["load_weight_lb"], data["sample_interval_miles"], key,
            )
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
        return Response(plan_data(plan))


class ReverseGeocodeView(APIView):
    def get(self, request):
        serializer = CoordinateSerializer(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        key = os.environ.get("GRAPHOPPER_API_KEY", "")
        if not key:
            return Response({"detail": "Geocoding provider is not configured."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        data = cast(CoordinateData, serializer.validated_data)
        try:
            name = reverse_geocode(RoutePoint(**data), key)
        except GeocodingProviderError as error:
            if error.upstream_status == 429:
                return rate_limit_response("graphhopper", "geocoding_rate_limited")
            return Response({"detail": "Place lookup is unavailable."}, status=status.HTTP_502_BAD_GATEWAY)
        return Response({"name": name})
