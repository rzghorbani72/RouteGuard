from datetime import datetime, timezone
from math import isfinite

from django.utils.dateparse import parse_datetime
from rest_framework import serializers

from routing.domain.checkpoints import SUPPORTED_INTERVALS


class FiniteFloatField(serializers.FloatField):
    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        if not isfinite(value):
            raise serializers.ValidationError("Must be a finite number.")
        return value


class CoordinateSerializer(serializers.Serializer):
    latitude = FiniteFloatField(min_value=-90, max_value=90)
    longitude = FiniteFloatField(min_value=-180, max_value=180)


class PlanRequestSerializer(serializers.Serializer):
    origin = CoordinateSerializer()
    destination = CoordinateSerializer()
    departure_at = serializers.CharField()
    load_weight_lb = FiniteFloatField(min_value=0)
    sample_interval_miles = serializers.ChoiceField(choices=SUPPORTED_INTERVALS)

    def validate_departure_at(self, value):
        try:
            departure = parse_datetime(value)
        except ValueError:
            departure = None
        if departure is None or departure.tzinfo is None or departure.utcoffset() is None:
            raise serializers.ValidationError("Use an ISO 8601 date and time with a timezone offset.")
        if departure < datetime.now(timezone.utc):
            raise serializers.ValidationError("Departure must not be in the past.")
        return departure

    def validate(self, attrs):
        if attrs["origin"] == attrs["destination"]:
            raise serializers.ValidationError({"destination": "Origin and destination must be different."})
        return attrs
