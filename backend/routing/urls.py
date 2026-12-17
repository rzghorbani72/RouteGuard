from django.urls import path

from routing.api.views import PlanView, ReverseGeocodeView

urlpatterns = [
    path("plan/", PlanView.as_view(), name="plan"),
    path("reverse-geocode/", ReverseGeocodeView.as_view(), name="reverse-geocode"),
]
