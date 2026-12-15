from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from .models import AuditLog, SupportCase, Ticket, Trip, Voucher

User = get_user_model()


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email", "role"]


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)

    class Meta:
        model = User
        fields = ["id", "email", "password", "role"]
        read_only_fields = ["id", "role"]

    def create(self, validated_data):
        return User.objects.create_user(
            email=validated_data["email"],
            password=validated_data["password"],
        )


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        data = super().validate(attrs)
        data["user"] = UserSerializer(self.user).data
        return data


class TripSerializer(serializers.ModelSerializer):
    class Meta:
        model = Trip
        fields = [
            "id",
            "origin",
            "destination",
            "departure_time",
            "price_cents",
            "total_seats",
            "available_seats",
        ]


class TicketCreateSerializer(serializers.Serializer):
    trip_id = serializers.IntegerField()
    seat_number = serializers.IntegerField(min_value=1)
    voucher_code = serializers.CharField(
        max_length=20,
        required=False,
        allow_blank=True,
        allow_null=True,
    )


class TicketSerializer(serializers.ModelSerializer):
    trip = TripSerializer(read_only=True)
    passenger_email = serializers.EmailField(source="user.email", read_only=True)
    cash_paid_cents = serializers.SerializerMethodField()

    class Meta:
        model = Ticket
        fields = [
            "id",
            "pnr_code",
            "passenger_email",
            "trip",
            "seat_number",
            "status",
            "price_paid_cents",
            "voucher_applied_cents",
            "cash_paid_cents",
            "created_at",
        ]

    def get_cash_paid_cents(self, obj):
        return obj.price_paid_cents - obj.voucher_applied_cents


class VoucherSerializer(serializers.ModelSerializer):
    owner_email = serializers.EmailField(source="user.email", read_only=True)
    source_pnr = serializers.CharField(
        source="source_ticket.pnr_code",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = Voucher
        fields = [
            "id",
            "code",
            "owner_email",
            "source_pnr",
            "initial_amount_cents",
            "remaining_amount_cents",
            "status",
            "expires_at",
            "created_at",
        ]


class RebookTicketSerializer(serializers.Serializer):
    new_trip_id = serializers.IntegerField()
    new_seat_number = serializers.IntegerField(min_value=1)


class AuditLogSerializer(serializers.ModelSerializer):
    actor_email = serializers.EmailField(source="actor.email", read_only=True)
    actor_role = serializers.CharField(source="actor.role", read_only=True)
    ticket_pnr = serializers.CharField(source="ticket.pnr_code", read_only=True)
    route = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = [
            "id",
            "actor_email",
            "actor_role",
            "ticket_pnr",
            "route",
            "action",
            "metadata",
            "created_at",
        ]

    def get_route(self, obj):
        return f"{obj.ticket.trip.origin} -> {obj.ticket.trip.destination}"


class SupportCaseCreateSerializer(serializers.Serializer):
    pnr_code = serializers.CharField(
        max_length=12,
        required=False,
        allow_blank=True,
        allow_null=True,
    )
    category = serializers.ChoiceField(choices=SupportCase.Category.choices)
    priority = serializers.ChoiceField(
        choices=SupportCase.Priority.choices,
        default=SupportCase.Priority.MEDIUM,
    )
    subject = serializers.CharField(max_length=160)
    description = serializers.CharField()


class SupportCaseUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=SupportCase.Status.choices, required=False)
    priority = serializers.ChoiceField(choices=SupportCase.Priority.choices, required=False)
    assign_to_me = serializers.BooleanField(required=False)
    resolution_note = serializers.CharField(required=False, allow_blank=True)


class SupportCaseSerializer(serializers.ModelSerializer):
    created_by_email = serializers.EmailField(source="created_by.email", read_only=True)
    assigned_agent_email = serializers.EmailField(
        source="assigned_agent.email",
        read_only=True,
        allow_null=True,
    )
    ticket_pnr = serializers.CharField(
        source="ticket.pnr_code",
        read_only=True,
        allow_null=True,
    )
    is_sla_breached = serializers.SerializerMethodField()

    class Meta:
        model = SupportCase
        fields = [
            "id",
            "case_number",
            "created_by_email",
            "assigned_agent_email",
            "ticket_pnr",
            "category",
            "priority",
            "status",
            "subject",
            "description",
            "resolution_note",
            "sla_due_at",
            "is_sla_breached",
            "resolved_at",
            "created_at",
            "updated_at",
        ]

    def get_is_sla_breached(self, obj):
        return obj.status != SupportCase.Status.RESOLVED and timezone.now() > obj.sla_due_at