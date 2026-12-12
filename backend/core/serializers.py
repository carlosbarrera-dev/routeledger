from django.contrib.auth import get_user_model
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from .models import Ticket, Trip, Voucher

from .models import Trip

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
        # Always force new public signups to PASSENGER to prevent privilege escalation
        return User.objects.create_user(
            email=validated_data["email"],
            password=validated_data["password"],
            role=User.Role.PASSENGER,
        )


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token["email"] = user.email
        token["role"] = user.role
        return token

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