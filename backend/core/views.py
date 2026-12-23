import secrets
import string
from datetime import timedelta

from django.conf import settings
from django.db import connection
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import generics, permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView

from .demo_trips import top_up_demo_trips
from .models import AuditLog, SupportCase, Ticket, Trip, User, Voucher
from .permissions import IsAgent
from .serializers import (
    AuditLogSerializer,
    CustomTokenObtainPairSerializer,
    RebookTicketSerializer,
    RegisterSerializer,
    SupportCaseCreateSerializer,
    SupportCaseSerializer,
    SupportCaseUpdateSerializer,
    TicketCreateSerializer,
    TicketSerializer,
    TripSerializer,
    UserSerializer,
    VoucherSerializer,
)
from .services import book_ticket, cancel_ticket_to_voucher, rebook_ticket

CASE_ALPHABET = string.ascii_uppercase + string.digits
SLA_HOURS_BY_PRIORITY = {
    SupportCase.Priority.URGENT: 2,
    SupportCase.Priority.HIGH: 6,
    SupportCase.Priority.MEDIUM: 24,
    SupportCase.Priority.LOW: 48,
}


def generate_case_number() -> str:
    while True:
        code = "SUP-" + "".join(secrets.choice(CASE_ALPHABET) for _ in range(6))
        if not SupportCase.objects.filter(case_number=code).exists():
            return code


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def health_check(request):
    try:
        connection.ensure_connection()
        db_status = "connected"
    except Exception:
        return Response(
            {"status": "error", "database": "unreachable"},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    return Response({"status": "ok", "database": db_status})


class RegisterView(generics.CreateAPIView):
    serializer_class = RegisterSerializer
    permission_classes = [permissions.AllowAny]


class LoginView(TokenObtainPairView):
    serializer_class = CustomTokenObtainPairSerializer


class MeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user).data)


class TripListView(generics.ListAPIView):
    serializer_class = TripSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        # No scheduler on the free hosting tier, so refresh demo departures on demand
        if settings.DEMO_TRIP_TOP_UP:
            top_up_demo_trips()

        queryset = Trip.objects.filter(departure_time__gt=timezone.now())
        origin = self.request.query_params.get("origin")
        destination = self.request.query_params.get("destination")
        date_str = self.request.query_params.get("date")

        if origin:
            queryset = queryset.filter(origin__icontains=origin.strip())
        if destination:
            queryset = queryset.filter(destination__icontains=destination.strip())
        if date_str:
            parsed_date = parse_date(date_str.strip())
            if not parsed_date:
                raise ValidationError({"date": "Invalid date format. Use YYYY-MM-DD."})
            queryset = queryset.filter(departure_time__date=parsed_date)

        return queryset


class TicketListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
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


class AuditLogListView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAgent]

    def get(self, request):
        queryset = AuditLog.objects.select_related("actor", "ticket", "ticket__trip")

        pnr = request.query_params.get("pnr")
        action = request.query_params.get("action")

        if pnr:
            queryset = queryset.filter(ticket__pnr_code__icontains=pnr.strip())
        if action:
            queryset = queryset.filter(action=action.strip().upper())

        return Response(AuditLogSerializer(queryset[:100], many=True).data)


class SupportCaseListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        queryset = SupportCase.objects.select_related(
            "created_by",
            "assigned_agent",
            "ticket",
        )

        if request.user.role == User.Role.PASSENGER:
            queryset = queryset.filter(created_by=request.user)

        case_status = request.query_params.get("status")
        priority = request.query_params.get("priority")
        breached = request.query_params.get("breached")

        if case_status:
            queryset = queryset.filter(status=case_status.strip().upper())
        if priority:
            queryset = queryset.filter(priority=priority.strip().upper())
        if breached and breached.lower() == "true":
            queryset = queryset.exclude(status=SupportCase.Status.RESOLVED).filter(
                sla_due_at__lt=timezone.now()
            )

        return Response(SupportCaseSerializer(queryset, many=True).data)

    def post(self, request):
        serializer = SupportCaseCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        linked_ticket = None
        raw_pnr = (data.get("pnr_code") or "").strip().upper()
        if raw_pnr:
            linked_ticket = Ticket.objects.filter(pnr_code=raw_pnr).first()
            if not linked_ticket:
                raise ValidationError({"pnr_code": f"Ticket {raw_pnr} not found."})
            if (
                request.user.role == User.Role.PASSENGER
                and linked_ticket.user_id != request.user.id
            ):
                raise ValidationError(
                    {"pnr_code": "You can only link your own tickets to a support case."}
                )

        priority = data["priority"]
        sla_hours = SLA_HOURS_BY_PRIORITY[priority]

        support_case = SupportCase.objects.create(
            case_number=generate_case_number(),
            created_by=request.user,
            ticket=linked_ticket,
            category=data["category"],
            priority=priority,
            status=SupportCase.Status.OPEN,
            subject=data["subject"].strip(),
            description=data["description"].strip(),
            sla_due_at=timezone.now() + timedelta(hours=sla_hours),
        )
        return Response(
            SupportCaseSerializer(support_case).data,
            status=status.HTTP_201_CREATED,
        )


class SupportCaseUpdateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAgent]

    def patch(self, request, case_id):
        try:
            support_case = SupportCase.objects.select_related(
                "created_by",
                "assigned_agent",
                "ticket",
            ).get(pk=case_id)
        except SupportCase.DoesNotExist:
            raise NotFound("Support case not found.")

        serializer = SupportCaseUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if "status" in data:
            support_case.status = data["status"]
            if support_case.status == SupportCase.Status.RESOLVED:
                support_case.resolved_at = support_case.resolved_at or timezone.now()
            else:
                support_case.resolved_at = None

        if "priority" in data:
            support_case.priority = data["priority"]

        if data.get("assign_to_me"):
            support_case.assigned_agent = request.user

        if "resolution_note" in data:
            support_case.resolution_note = data["resolution_note"].strip()

        support_case.save()
        return Response(SupportCaseSerializer(support_case).data)