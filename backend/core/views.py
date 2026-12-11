from django.db import connection
from django.db.utils import OperationalError
from django.utils.dateparse import parse_date
from rest_framework import generics, permissions, status
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView

from .models import Trip
from .serializers import (
    CustomTokenObtainPairSerializer,
    RegisterSerializer,
    TripSerializer,
    UserSerializer,
)


@api_view(["GET"])
def health_check(request):
    try:
        connection.ensure_connection()
        return Response(
            {"status": "ok", "db": "connected"},
            status=status.HTTP_200_OK,
        )
    except OperationalError:
        return Response(
            {"status": "error", "db": "disconnected"},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )


class RegisterView(generics.CreateAPIView):
    serializer_class = RegisterSerializer
    permission_classes = [permissions.AllowAny]


class LoginView(TokenObtainPairView):
    serializer_class = CustomTokenObtainPairSerializer
    permission_classes = [permissions.AllowAny]


class MeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user).data)


class TripListView(generics.ListAPIView):
    serializer_class = TripSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        queryset = Trip.objects.all()
        origin = self.request.query_params.get("origin")
        destination = self.request.query_params.get("destination")
        date_str = self.request.query_params.get("date")

        if origin:
            queryset = queryset.filter(origin__icontains=origin.strip())

        if destination:
            queryset = queryset.filter(destination__icontains=destination.strip())

        if date_str:
            parsed_date = parse_date(date_str)
            if not parsed_date:
                raise ValidationError({"date": "Invalid date format. Use YYYY-MM-DD."})
            queryset = queryset.filter(departure_time__date=parsed_date)

        return queryset