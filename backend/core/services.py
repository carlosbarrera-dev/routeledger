import json
import secrets
import string
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from .models import AuditLog, IdempotencyRecord, Ticket, Trip, User, Voucher
from .serializers import TicketSerializer, VoucherSerializer

CODE_ALPHABET = string.ascii_uppercase + string.digits


def generate_pnr_code() -> str:
    while True:
        code = "RL-" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if not Ticket.objects.filter(pnr_code=code).exists():
            return code


def generate_voucher_code() -> str:
    while True:
        code = "VCH-" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if not Voucher.objects.filter(code=code).exists():
            return code


def _normalize_idempotency_key(raw_key: str | None) -> str:
    if not raw_key or not raw_key.strip():
        raise ValidationError({"detail": "Idempotency-Key header is required."})
    clean_key = raw_key.strip()
    if len(clean_key) > 100:
        raise ValidationError({"detail": "Idempotency-Key must be 100 characters or fewer."})
    return clean_key


def _to_json_safe(payload: dict) -> dict:
    return json.loads(json.dumps(payload))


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


def cancel_ticket_to_voucher(
    *,
    actor: User,
    ticket_id: int,
    idempotency_key: str | None,
) -> tuple[dict, int]:
    clean_key = _normalize_idempotency_key(idempotency_key)
    endpoint = f"POST /api/tickets/{ticket_id}/cancel-to-voucher/"

    with transaction.atomic():
        # Fast path: replay cached result if this key already succeeded
        existing = IdempotencyRecord.objects.filter(
            key=clean_key,
            user=actor,
            endpoint=endpoint,
        ).first()
        if existing:
            return {**existing.response_body, "idempotent_replay": True}, existing.status_code

        trip_id = (
            Ticket.objects.filter(pk=ticket_id)
            .values_list("trip_id", flat=True)
            .first()
        )
        if trip_id is None:
            raise NotFound("Ticket not found.")

        # Always lock Trip before Ticket to keep lock ordering consistent with book_ticket()
        trip = Trip.objects.select_for_update().get(pk=trip_id)
        ticket = (
            Ticket.objects.select_for_update()
            .select_related("user", "trip")
            .get(pk=ticket_id)
        )

        # Re-check after acquiring the row locks to handle simultaneous duplicate clicks
        existing = IdempotencyRecord.objects.filter(
            key=clean_key,
            user=actor,
            endpoint=endpoint,
        ).first()
        if existing:
            return {**existing.response_body, "idempotent_replay": True}, existing.status_code

        if actor.role == User.Role.PASSENGER and ticket.user_id != actor.id:
            raise PermissionDenied("You do not have permission to cancel this ticket.")

        if ticket.status != Ticket.Status.ACTIVE:
            raise ValidationError(
                {"detail": f"Cannot cancel a ticket with status {ticket.status}."}
            )

        ticket.status = Ticket.Status.CANCELLED_VOUCHERED
        ticket.save(update_fields=["status"])

        trip.available_seats += 1
        trip.save(update_fields=["available_seats"])

        # Voucher always belongs to ticket.user, even when an AGENT triggers the refund
        voucher = Voucher.objects.create(
            code=generate_voucher_code(),
            user=ticket.user,
            source_ticket=ticket,
            initial_amount_cents=ticket.price_paid_cents,
            remaining_amount_cents=ticket.price_paid_cents,
            status=Voucher.Status.ACTIVE,
            expires_at=timezone.now() + timedelta(days=180),
        )

        AuditLog.objects.create(
            actor=actor,
            ticket=ticket,
            action=AuditLog.Action.REFUNDED,
            metadata={
                "pnr_code": ticket.pnr_code,
                "seat_released": ticket.seat_number,
                "voucher_code": voucher.code,
                "voucher_amount_cents": voucher.initial_amount_cents,
                "idempotency_key": clean_key,
            },
        )

        ticket.refresh_from_db()
        payload = _to_json_safe(
            {
                "ticket": TicketSerializer(ticket).data,
                "voucher": VoucherSerializer(voucher).data,
                "idempotent_replay": False,
            }
        )

        IdempotencyRecord.objects.create(
            key=clean_key,
            user=actor,
            endpoint=endpoint,
            status_code=200,
            response_body=payload,
        )

        return payload, 200


def rebook_ticket(
    *,
    actor: User,
    ticket_id: int,
    new_trip_id: int,
    new_seat_number: int,
    idempotency_key: str | None,
) -> tuple[dict, int]:
    clean_key = _normalize_idempotency_key(idempotency_key)
    endpoint = f"POST /api/tickets/{ticket_id}/rebook/"

    with transaction.atomic():
        existing = IdempotencyRecord.objects.filter(
            key=clean_key,
            user=actor,
            endpoint=endpoint,
        ).first()
        if existing:
            return {**existing.response_body, "idempotent_replay": True}, existing.status_code

        old_trip_id = (
            Ticket.objects.filter(pk=ticket_id)
            .values_list("trip_id", flat=True)
            .first()
        )
        if old_trip_id is None:
            raise NotFound("Ticket not found.")

        # Lock involved Trip rows in ascending ID order to prevent deadlocks
        trip_ids = sorted({old_trip_id, new_trip_id})
        locked_trips = list(
            Trip.objects.select_for_update().filter(pk__in=trip_ids).order_by("id")
        )
        trips_by_id = {t.id: t for t in locked_trips}

        if new_trip_id not in trips_by_id:
            raise ValidationError({"new_trip_id": "Destination trip not found."})

        old_trip = trips_by_id[old_trip_id]
        new_trip = trips_by_id[new_trip_id]

        old_ticket = (
            Ticket.objects.select_for_update()
            .select_related("user", "trip")
            .get(pk=ticket_id)
        )

        existing = IdempotencyRecord.objects.filter(
            key=clean_key,
            user=actor,
            endpoint=endpoint,
        ).first()
        if existing:
            return {**existing.response_body, "idempotent_replay": True}, existing.status_code

        if actor.role == User.Role.PASSENGER and old_ticket.user_id != actor.id:
            raise PermissionDenied("You do not have permission to rebook this ticket.")

        if old_ticket.status != Ticket.Status.ACTIVE:
            raise ValidationError(
                {"detail": f"Cannot rebook a ticket with status {old_ticket.status}."}
            )

        if new_seat_number < 1 or new_seat_number > new_trip.total_seats:
            raise ValidationError(
                {
                    "new_seat_number": f"Seat number must be between 1 and {new_trip.total_seats}."
                }
            )

        if old_trip.id == new_trip.id and old_ticket.seat_number == new_seat_number:
            raise ValidationError(
                {"detail": "Ticket is already booked for this exact trip and seat."}
            )

        if old_trip.id != new_trip.id and new_trip.available_seats <= 0:
            raise ValidationError({"new_trip_id": "Target trip is sold out."})

        seat_taken = Ticket.objects.filter(
            trip=new_trip,
            seat_number=new_seat_number,
            status=Ticket.Status.ACTIVE,
        ).exists()
        if seat_taken:
            raise ValidationError(
                {"new_seat_number": f"Seat {new_seat_number} is already booked on the target trip."}
            )

        # Mark old ticket REBOOKED first (frees its seat under unique_active_seat_per_trip)
        old_ticket.status = Ticket.Status.REBOOKED
        old_ticket.save(update_fields=["status"])

        if old_trip.id != new_trip.id:
            old_trip.available_seats += 1
            old_trip.save(update_fields=["available_seats"])
            new_trip.available_seats -= 1
            new_trip.save(update_fields=["available_seats"])

        new_ticket = Ticket.objects.create(
            pnr_code=generate_pnr_code(),
            user=old_ticket.user,
            trip=new_trip,
            seat_number=new_seat_number,
            status=Ticket.Status.ACTIVE,
            price_paid_cents=new_trip.price_cents,
            voucher_applied_cents=0,
        )

        # Positive = passenger pays fare difference; Negative = auto-issue change voucher
        fare_diff_cents = new_trip.price_cents - old_ticket.price_paid_cents
        additional_charge_cents = max(fare_diff_cents, 0)
        change_voucher = None

        if fare_diff_cents < 0:
            credit_cents = abs(fare_diff_cents)
            change_voucher = Voucher.objects.create(
                code=generate_voucher_code(),
                user=old_ticket.user,
                source_ticket=old_ticket,
                initial_amount_cents=credit_cents,
                remaining_amount_cents=credit_cents,
                status=Voucher.Status.ACTIVE,
                expires_at=timezone.now() + timedelta(days=180),
            )

        AuditLog.objects.create(
            actor=actor,
            ticket=old_ticket,
            action=AuditLog.Action.REBOOKED,
            metadata={
                "old_pnr": old_ticket.pnr_code,
                "new_pnr": new_ticket.pnr_code,
                "old_trip_id": old_trip.id,
                "new_trip_id": new_trip.id,
                "old_seat": old_ticket.seat_number,
                "new_seat": new_seat_number,
                "fare_difference_cents": fare_diff_cents,
                "additional_charge_cents": additional_charge_cents,
                "change_voucher_code": change_voucher.code if change_voucher else None,
                "idempotency_key": clean_key,
            },
        )

        old_ticket.refresh_from_db()
        new_ticket.refresh_from_db()
        payload = _to_json_safe(
            {
                "old_ticket": TicketSerializer(old_ticket).data,
                "new_ticket": TicketSerializer(new_ticket).data,
                "fare_difference_cents": fare_diff_cents,
                "additional_charge_cents": additional_charge_cents,
                "change_voucher": VoucherSerializer(change_voucher).data if change_voucher else None,
                "idempotent_replay": False,
            }
        )

        IdempotencyRecord.objects.create(
            key=clean_key,
            user=actor,
            endpoint=endpoint,
            status_code=200,
            response_body=payload,
        )

        return payload, 200