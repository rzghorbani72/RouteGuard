"""Convert planning results to the public API response shape."""

from routing.domain.risk import Risk, RiskAssessment, Weather
from routing.services import PlannedCheckpoint, PlannedRoute, TripPlan


def serialize_weather(weather: Weather) -> dict:
    return {
        "wind_mph": weather.wind_mph,
        "rain_in_per_hour": weather.rain_in_per_hour,
        "snow_in_per_hour": weather.snow_in_per_hour,
        "visibility_m": weather.visibility_m,
        "weather_code": weather.weather_code,
        "temperature_c": weather.temperature_c,
    }


def serialize_assessment(assessment: RiskAssessment) -> dict:
    risk = assessment.risk
    return {
        "risk": risk.name.lower() if risk is not None else None,
        "risk_reasons": list(assessment.reasons),
        "missing_weather": list(assessment.missing),
    }


def serialize_checkpoint(checkpoint: PlannedCheckpoint) -> dict:
    location = checkpoint.location
    assessment = serialize_assessment(checkpoint.assessment)
    return {
        "latitude": location.point.latitude,
        "longitude": location.point.longitude,
        "distance_miles": location.distance_miles,
        "eta": location.eta.isoformat(),
        "weather": serialize_weather(checkpoint.weather),
        **assessment,
        "forecast": [
            {
                "weather": serialize_weather(weather),
                "risk": assessment.risk.name.lower() if assessment.risk is not None else None,
                "missing_weather": list(assessment.missing),
            }
            for weather, assessment in checkpoint.forecast
        ],
    }


def serialize_route(route: PlannedRoute) -> dict:
    return {
        "id": route.summary.route_id,
        "geometry": {
            "type": "LineString",
            "coordinates": [
                [point.longitude, point.latitude]
                for point in route.provider_route.geometry
            ],
        },
        "distance_miles": route.provider_route.distance_miles,
        "duration_seconds": route.provider_route.duration_seconds,
        "checkpoints": [serialize_checkpoint(point) for point in route.checkpoints],
        "miles_by_risk": {
            risk.name.lower(): route.summary.miles_by_risk[risk]
            for risk in Risk
        },
        "average_risk": route.summary.average_risk,
        "eligible": route.summary.eligible,
    }


def serialize_trip_plan(plan: TripPlan) -> dict:
    routes = [serialize_route(route) for route in plan.routes]
    first_route = plan.routes[0] if plan.routes else None
    first_checkpoint = first_route.checkpoints[0] if first_route and first_route.checkpoints else None
    limitations = [
        "Routes use a car profile and are not verified for truck restrictions.",
        "Checkpoint ETAs assume constant average speed; checkpoint distances are estimated from geometry.",
    ]
    if len(routes) < 3:
        limitations.append("Fewer than three distinct routes were returned.")
    if plan.weather_source == "tomorrow_io":
        limitations.append("Tomorrow.io uses hourly rain and snow intensity estimates at forecast timestamps.")
    if plan.weather_source == "weatherapi":
        limitations.append("WeatherAPI forecasts cover three local calendar days. Rain is unassessed when mixed precipitation cannot be separated.")

    return {
        "routes": routes,
        "recommended_route_id": plan.recommended_route_id,
        "forecast_start": first_checkpoint.location.eta.isoformat() if first_checkpoint else None,
        "weather_source": plan.weather_source,
        "limitations": limitations,
    }
