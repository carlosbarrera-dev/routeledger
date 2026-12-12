from django.db import connection
from django.db.utils import OperationalError
from django.utils.dateparse import parse_date
from rest_framework import generics, permissions, status
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView

from .models import Ticket, Trip, User, Voucher
from .serializers import (
    CustomTokenObtainPairSerializer,
    RebookTicketSerializer,
    RegisterSerializer,
    TicketCreateSerializer,
    TicketSerializer,
    TripSerializer,
    UserSerializer,
    VoucherSerializer,
)
from .services import book_ticket, cancel_ticket_to_voucher, rebook_ticket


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
    
class TicketListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        # select_related joins trip and user in 1 SQL query instead of N+1 queries
        queryset = Ticket.objects.select_related("trip", "user")

        if request.user.role == User.Role.PASSENGER:
            queryset = queryset.filter(user=request.user)

        pnr = request.query_params.get("pnr")
        ticket_status = request.query_params.get("status")

        if pnr:
            queryset = queryset.filter(pnr_code__icontains=pnr.strip())
        if ticket_status:
            queryset = queryset.filter(status=ticket_status.strip().upper())

        return Response(TicketSerializer(queryset, many=True).data)

    def post(self, request):
        serializer = TicketCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        ticket = book_ticket(
            actor=request.user,
            trip_id=serializer.validated_data["trip_id"],
            seat_number=serializer.validated_data["seat_number"],
            voucher_code=serializer.validated_data.get("voucher_code"),
        )
        return Response(TicketSerializer(ticket).data, status=status.HTTP_201_CREATED)


class VoucherListView(generics.ListAPIView):
    serializer_class = VoucherSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        queryset = Voucher.objects.select_related("user", "source_ticket")
        if self.request.user.role == User.Role.PASSENGER:
            queryset = queryset.filter(user=self.request.user)
        return queryset
    
class TicketCancelToVoucherView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, ticket_id):
        payload, status_code = cancel_ticket_to_voucher(
            actor=request.user,
            ticket_id=ticket_id,
            idempotency_key=request.headers.get("Idempotency-Key"),
        )
        return Response(payload, status=status_code)


class TicketRebookView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, ticket_id):
        serializer = RebookTicketSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        payload, status_code = rebook_ticket(
            actor=request.user,
            ticket_id=ticket_id,
            new_trip_id=serializer.validated_data["new_trip_id"],
            new_seat_number=serializer.validated_data["new_seat_number"],
            idempotency_key=request.headers.get("Idempotency-Key"),
        )
        return Response(payload, status=status_code)
    
    