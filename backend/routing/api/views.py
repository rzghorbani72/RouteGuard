import os
from datetime import datetime
from typing import TypedDict, cast

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from routing.api.serializers import CoordinateSerializer, PlanRequestSerializer
from routing.domain.checkpoints import RoutePoint
from routing.domain.risk import Risk
from routing.providers.graphhopper import RoutingProviderError
from routing.providers.geocoding import GeocodingProviderError, reverse_geocode
from routing.providers.open_meteo import WeatherProviderError
from routing.services import TripPlan, plan_trip


class CoordinateData(TypedDict):
    latitude: float
    longitude: float


class PlanData(TypedDict):
    origin: CoordinateData
    destination: CoordinateData
    departure_at: datetime
    load_weight_lb: float
    sample_interval_miles: int


def plan_response(plan: TripPlan) -> dict:
    routes = []
    for route in plan.routes:
        checkpoints = []
        for item in route.checkpoints:
            risk = item.assessment.risk
            checkpoints.append({
                "latitude": item.location.point.latitude,
                "longitude": item.location.point.longitude,
                "distance_miles": item.location.distance_miles,
                "eta": item.location.eta.isoformat(),
                "weather": {
                    "wind_mph": item.weather.wind_mph,
                    "rain_in_per_hour": item.weather.rain_in_per_hour,
                    "snow_in_per_hour": item.weather.snow_in_per_hour,
                    "visibility_m": item.weather.visibility_m,
                    "weather_code": item.weather.weather_code,
                    "temperature_c": item.weather.temperature_c,
                },
                "risk": risk.name.lower() if risk is not None else None,
                "risk_reasons": list(item.assessment.reasons),
                "missing_weather": list(item.assessment.missing),
                "forecast": [{
                    "weather": {"wind_mph": weather.wind_mph, "rain_in_per_hour": weather.rain_in_per_hour, "snow_in_per_hour": weather.snow_in_per_hour, "visibility_m": weather.visibility_m, "weather_code": weather.weather_code, "temperature_c": weather.temperature_c},
                    "risk": assessment.risk.name.lower() if assessment.risk is not None else None,
                    "missing_weather": list(assessment.missing),
                } for weather, assessment in item.forecast],
            })
        routes.append({
            "id": route.summary.route.route_id,
            "geometry": {"type": "LineString", "coordinates": [[point.longitude, point.latitude] for point in route.provider_route.geometry]},
            "distance_miles": route.provider_route.distance_miles,
            "duration_seconds": route.provider_route.duration_seconds,
            "checkpoints": checkpoints,
            "miles_by_risk": {risk.name.lower(): route.summary.miles_by_risk[risk] for risk in Risk},
            "average_risk": route.summary.average_risk,
            "eligible": route.summary.eligible,
        })
    return {
        "routes": routes,
        "recommended_route_id": plan.recommended_route_id,
        "forecast_start": plan.routes[0].checkpoints[0].location.eta.isoformat() if plan.routes else None,
        "limitations": [
            "Routes use a car profile and are not verified for truck restrictions.",
            "Checkpoint ETAs assume constant average speed; checkpoint distances are estimated from geometry.",
        ] + (["Fewer than three distinct routes were returned."] if len(routes) < 3 else []),
    }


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
        except RoutingProviderError:
            return Response({"detail": "The routing provider is unavailable or returned invalid data."}, status=status.HTTP_502_BAD_GATEWAY)
        except WeatherProviderError:
            return Response({"detail": "The weather provider is unavailable or returned invalid data."}, status=status.HTTP_502_BAD_GATEWAY)
        except ValueError as error:
            return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(plan_response(plan))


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
        except GeocodingProviderError:
            return Response({"detail": "Place lookup is unavailable."}, status=status.HTTP_502_BAD_GATEWAY)
        return Response({"name": name})
