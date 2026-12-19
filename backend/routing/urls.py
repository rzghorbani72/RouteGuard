from django.urls import path

from routing.api.views import TripPlanView, ReverseGeocodeView

urlpatterns = [
    path("plan/", TripPlanView.as_view(), name="plan"),
    path("reverse-geocode/", ReverseGeocodeView.as_view(), name="reverse-geocode"),
]
