"""Convert planning results to the public API response shape."""

from routing.domain.risk import Risk, RiskAssessment, Weather
from routing.services import PlannedCheckpoint, PlannedRoute, TripPlan


def weather_data(weather: Weather) -> dict:
    return {
        "wind_mph": weather.wind_mph,
        "rain_in_per_hour": weather.rain_in_per_hour,
        "snow_in_per_hour": weather.snow_in_per_hour,
        "visibility_m": weather.visibility_m,
        "weather_code": weather.weather_code,
        "temperature_c": weather.temperature_c,
    }


def assessment_data(assessment: RiskAssessment) -> dict:
    risk = assessment.risk
    return {
        "risk": risk.name.lower() if risk is not None else None,
        "risk_reasons": list(assessment.reasons),
        "missing_weather": list(assessment.missing),
    }


def checkpoint_data(checkpoint: PlannedCheckpoint) -> dict:
    location = checkpoint.location
    assessment = assessment_data(checkpoint.assessment)
    return {
        "latitude": location.point.latitude,
        "longitude": location.point.longitude,
        "distance_miles": location.distance_miles,
        "eta": location.eta.isoformat(),
        "weather": weather_data(checkpoint.weather),
        **assessment,
        "forecast": [
            {
                "weather": weather_data(weather),
                "risk": assessment.risk.name.lower() if assessment.risk is not None else None,
                "missing_weather": list(assessment.missing),
            }
            for weather, assessment in checkpoint.forecast
        ],
    }


def route_data(route: PlannedRoute) -> dict:
    return {
        "id": route.summary.route.route_id,
        "geometry": {
            "type": "LineString",
            "coordinates": [
                [point.longitude, point.latitude]
                for point in route.provider_route.geometry
            ],
        },
        "distance_miles": route.provider_route.distance_miles,
        "duration_seconds": route.provider_route.duration_seconds,
        "checkpoints": [checkpoint_data(point) for point in route.checkpoints],
        "miles_by_risk": {
            risk.name.lower(): route.summary.miles_by_risk[risk]
            for risk in Risk
        },
        "average_risk": route.summary.average_risk,
        "eligible": route.summary.eligible,
    }


def plan_data(plan: TripPlan) -> dict:
    routes = [route_data(route) for route in plan.routes]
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

    return {
        "routes": routes,
        "recommended_route_id": plan.recommended_route_id,
        "forecast_start": first_checkpoint.location.eta.isoformat() if first_checkpoint else None,
        "weather_source": plan.weather_source,
        "limitations": limitations,
    }
