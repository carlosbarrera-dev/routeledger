import secrets
import string

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import AuditLog, Ticket, Trip, User, Voucher

PNR_ALPHABET = string.ascii_uppercase + string.digits


def generate_pnr_code() -> str:
    while True:
        code = "RL-" + "".join(secrets.choice(PNR_ALPHABET) for _ in range(6))
        if not Ticket.objects.filter(pnr_code=code).exists():
            return code


def book_ticket(
    *,
    actor: User,
    trip_id: int,
    seat_number: int,
    voucher_code: str | None = None,
) -> Ticket:
    with transaction.atomic():
        # 1. Row-level lock on the Trip so concurrent requests queue up instead of overselling
        try:
            trip = Trip.objects.select_for_update().get(pk=trip_id)
        except Trip.DoesNotExist:
            raise ValidationError({"trip_id": "Trip not found."})

        if seat_number < 1 or seat_number > trip.total_seats:
            raise ValidationError(
                {"seat_number": f"Seat number must be between 1 and {trip.total_seats}."}
            )

        if trip.available_seats <= 0:
            raise ValidationError({"trip_id": "This trip is sold out."})

        seat_taken = Ticket.objects.filter(
            trip=trip,
            seat_number=seat_number,
            status=Ticket.Status.ACTIVE,
        ).exists()
        if seat_taken:
            raise ValidationError(
                {"seat_number": f"Seat {seat_number} is already booked on this trip."}
            )

        # 2. Optional atomic voucher lock & partial balance deduction
        voucher = None
        voucher_applied_cents = 0

        if voucher_code and voucher_code.strip():
            normalized_code = voucher_code.strip().upper()
            try:
                voucher = Voucher.objects.select_for_update().get(code=normalized_code)
            except Voucher.DoesNotExist:
                raise ValidationError({"voucher_code": "Voucher code not found."})

            if actor.role == User.Role.PASSENGER and voucher.user_id != actor.id:
                raise ValidationError(
                    {"voucher_code": "You do not have permission to use this voucher."}
                )

            if voucher.expires_at <= timezone.now():
                if voucher.status == Voucher.Status.ACTIVE:
                    voucher.status = Voucher.Status.EXPIRED
                    voucher.save(update_fields=["status"])
                raise ValidationError({"voucher_code": "This voucher has expired."})

            if voucher.status != Voucher.Status.ACTIVE or voucher.remaining_amount_cents <= 0:
                raise ValidationError({"voucher_code": "This voucher has no remaining balance."})

            voucher_applied_cents = min(voucher.remaining_amount_cents, trip.price_cents)
            voucher.remaining_amount_cents -= voucher_applied_cents
            if voucher.remaining_amount_cents == 0:
                voucher.status = Voucher.Status.DEPLETED
            voucher.save(update_fields=["remaining_amount_cents", "status"])

        # 3. Deduct seat inventory & create the active ticket
        trip.available_seats -= 1
        trip.save(update_fields=["available_seats"])

        cash_paid_cents = trip.price_cents - voucher_applied_cents
        ticket = Ticket.objects.create(
            pnr_code=generate_pnr_code(),
            user=actor,
            trip=trip,
            seat_number=seat_number,
            status=Ticket.Status.ACTIVE,
            price_paid_cents=trip.price_cents,
            voucher_applied_cents=voucher_applied_cents,
        )

        # 4. Write immutable audit record inside the exact same transaction
        AuditLog.objects.create(
            actor=actor,
            ticket=ticket,
            action=AuditLog.Action.BOOKED,
            metadata={
                "trip_id": trip.id,
                "route": f"{trip.origin} -> {trip.destination}",
                "seat_number": seat_number,
                "price_paid_cents": trip.price_cents,
                "voucher_code": voucher.code if voucher else None,
                "voucher_applied_cents": voucher_applied_cents,
                "cash_paid_cents": cash_paid_cents,
            },
        )

        return ticket