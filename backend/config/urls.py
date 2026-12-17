from django.urls import include, path
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView


class HealthView(APIView):
    def get(self, _request: Request) -> Response:
        return Response({"status": "ok"}, status=status.HTTP_200_OK)


urlpatterns = [
    path("api/health/", HealthView.as_view(), name="health"),
    path("api/routing/", include("routing.urls")),
]
