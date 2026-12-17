from django.urls import path

from routing.api.views import PlanView

urlpatterns = [path("plan/", PlanView.as_view(), name="plan")]
