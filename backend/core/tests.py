from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.db import connections
from django.utils import timezone
from rest_framework.test import APIClient

from core.demo_trips import DEMO_TRIP_SCHEDULE, top_up_demo_trips
from core.models import AuditLog, SupportCase, Ticket, Trip, Voucher

User = get_user_model()


def make_authed_client(user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def passenger(db):
    return User.objects.create_user(
        email="passenger@test.com",
        password="TestPassword123!",
        role=User.Role.PASSENGER,
    )


@pytest.fixture
def other_passenger(db):
    return User.objects.create_user(
        email="other@test.com",
        password="TestPassword123!",
        role=User.Role.PASSENGER,
    )


@pytest.fixture
def agent(db):
    return User.objects.create_user(
        email="agent@test.com",
        password="TestPassword123!",
        role=User.Role.AGENT,
        is_staff=True,
    )


@pytest.fixture
def trips(db):
    base = timezone.now() + timedelta(days=2)
    cheap = Trip.objects.create(
        origin="Houston, TX",
        destination="San Antonio, TX",
        departure_time=base,
        price_cents=2800,
        total_seats=36,
        available_seats=36,
    )
    mid = Trip.objects.create(
        origin="Dallas, TX",
        destination="Austin, TX",
        departure_time=base + timedelta(hours=3),
        price_cents=3500,
        total_seats=36,
        available_seats=36,
    )
    expensive = Trip.objects.create(
        origin="Los Angeles, CA",
        destination="Las Vegas, NV",
        departure_time=base + timedelta(hours=6),
        price_cents=5200,
        total_seats=40,
        available_seats=40,
    )
    return {"cheap": cheap, "mid": mid, "expensive": expensive}


@pytest.mark.django_db
def test_health_and_jwt_login_flow(passenger):
    client = APIClient()

    health = client.get("/api/health/")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    login = client.post(
        "/api/auth/login/",
        {"email": "passenger@test.com", "password": "TestPassword123!"},
        format="json",
    )
    assert login.status_code == 200
    assert "access" in login.data
    assert login.data["user"]["role"] == "PASSENGER"


@pytest.mark.django_db
def test_booking_applies_partial_voucher_and_blocks_duplicate_seat(passenger, trips):
    voucher = Voucher.objects.create(
        code="TEST50",
        user=passenger,
        initial_amount_cents=5000,
        remaining_amount_cents=5000,
        status=Voucher.Status.ACTIVE,
        expires_at=timezone.now() + timedelta(days=30),
    )
    client = make_authed_client(passenger)

    # 1. Book $35.00 trip with $50.00 voucher -> $15.00 left, $0 cash paid
    first = client.post(
        "/api/tickets/",
        {"trip_id": trips["mid"].id, "seat_number": 7, "voucher_code": "TEST50"},
        format="json",
    )
    assert first.status_code == 201
    assert first.data["price_paid_cents"] == 3500
    assert first.data["voucher_applied_cents"] == 3500
    assert first.data["cash_paid_cents"] == 0

    voucher.refresh_from_db()
    trips["mid"].refresh_from_db()
    assert voucher.remaining_amount_cents == 1500
    assert voucher.status == Voucher.Status.ACTIVE
    assert trips["mid"].available_seats == 35

    # 2. Attempt duplicate seat -> must fail and NOT touch voucher balance
    duplicate = client.post(
        "/api/tickets/",
        {"trip_id": trips["mid"].id, "seat_number": 7, "voucher_code": "TEST50"},
        format="json",
    )
    assert duplicate.status_code == 400
    voucher.refresh_from_db()
    trips["mid"].refresh_from_db()
    assert voucher.remaining_amount_cents == 1500
    assert trips["mid"].available_seats == 35
    assert AuditLog.objects.filter(action=AuditLog.Action.BOOKED).count() == 1


@pytest.mark.django_db
def test_passenger_cannot_use_another_users_voucher(passenger, other_passenger, trips):
    Voucher.objects.create(
        code="PRIVATE20",
        user=other_passenger,
        initial_amount_cents=2000,
        remaining_amount_cents=2000,
        status=Voucher.Status.ACTIVE,
        expires_at=timezone.now() + timedelta(days=30),
    )
    client = make_authed_client(passenger)

    res = client.post(
        "/api/tickets/",
        {"trip_id": trips["cheap"].id, "seat_number": 3, "voucher_code": "PRIVATE20"},
        format="json",
    )
    assert res.status_code == 400
    assert "voucher_code" in res.data


@pytest.mark.django_db(transaction=True)
def test_concurrent_same_seat_booking_allows_exactly_one_winner():
    # ADR-002 verification: 5 concurrent threads racing for Seat 10 on PostgreSQL
    base = timezone.now() + timedelta(days=5)
    trip = Trip.objects.create(
        origin="New York, NY",
        destination="Boston, MA",
        departure_time=base,
        price_cents=4000,
        total_seats=40,
        available_seats=40,
    )
    users = [
        User.objects.create_user(
            email=f"racer{i}@test.com",
            password="TestPassword123!",
            role=User.Role.PASSENGER,
        )
        for i in range(5)
    ]

    def attempt_booking(user):
        try:
            client = make_authed_client(user)
            response = client.post(
                "/api/tickets/",
                {"trip_id": trip.id, "seat_number": 10},
                format="json",
            )
            return response.status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=5) as executor:
        results = list(executor.map(attempt_booking, users))

    trip.refresh_from_db()
    assert results.count(201) == 1
    assert results.count(400) == 4
    assert trip.available_seats == 39
    assert Ticket.objects.filter(trip=trip, seat_number=10, status=Ticket.Status.ACTIVE).count() == 1


@pytest.mark.django_db
def test_cancel_to_voucher_is_idempotent_on_replay(passenger, trips):
    client = make_authed_client(passenger)
    booked = client.post(
        "/api/tickets/",
        {"trip_id": trips["mid"].id, "seat_number": 4},
        format="json",
    )
    ticket_id = booked.data["id"]
    idem_key = "cancel-replay-key-001"

    first = client.post(
        f"/api/tickets/{ticket_id}/cancel-to-voucher/",
        HTTP_IDEMPOTENCY_KEY=idem_key,
    )
    assert first.status_code == 200
    assert first.data["idempotent_replay"] is False
    assert first.data["ticket"]["status"] == "CANCELLED_VOUCHERED"
    assert first.data["voucher"]["initial_amount_cents"] == 3500

    # Replay exact same Idempotency-Key -> same voucher, no duplicate created
    replay = client.post(
        f"/api/tickets/{ticket_id}/cancel-to-voucher/",
        HTTP_IDEMPOTENCY_KEY=idem_key,
    )
    assert replay.status_code == 200
    assert replay.data["idempotent_replay"] is True
    assert replay.data["voucher"]["code"] == first.data["voucher"]["code"]

    trips["mid"].refresh_from_db()
    assert trips["mid"].available_seats == 36
    assert Voucher.objects.filter(source_ticket_id=ticket_id).count() == 1


@pytest.mark.django_db
def test_rebook_to_lower_fare_mints_change_voucher_and_replays_idempotently(passenger, trips):
    client = make_authed_client(passenger)
    booked = client.post(
        "/api/tickets/",
        {"trip_id": trips["mid"].id, "seat_number": 2},  # $35.00
        format="json",
    )
    ticket_id = booked.data["id"]
    idem_key = "rebook-lower-fare-key-001"

    # Rebook from $35.00 to $28.00 -> should auto-mint $7.00 (700c) change voucher
    first = client.post(
        f"/api/tickets/{ticket_id}/rebook/",
        {"new_trip_id": trips["cheap"].id, "new_seat_number": 8},
        format="json",
        HTTP_IDEMPOTENCY_KEY=idem_key,
    )
    assert first.status_code == 200
    assert first.data["idempotent_replay"] is False
    assert first.data["fare_difference_cents"] == -700
    assert first.data["additional_charge_cents"] == 0
    assert first.data["change_voucher"] is not None
    assert first.data["change_voucher"]["initial_amount_cents"] == 700
    assert first.data["old_ticket"]["status"] == "REBOOKED"
    assert first.data["new_ticket"]["status"] == "ACTIVE"

    replay = client.post(
        f"/api/tickets/{ticket_id}/rebook/",
        {"new_trip_id": trips["cheap"].id, "new_seat_number": 8},
        format="json",
        HTTP_IDEMPOTENCY_KEY=idem_key,
    )
    assert replay.status_code == 200
    assert replay.data["idempotent_replay"] is True
    assert replay.data["new_ticket"]["pnr_code"] == first.data["new_ticket"]["pnr_code"]
    assert Voucher.objects.filter(source_ticket_id=ticket_id).count() == 1


@pytest.mark.django_db
def test_rebook_to_higher_fare_collects_difference(passenger, trips):
    client = make_authed_client(passenger)
    booked = client.post(
        "/api/tickets/",
        {"trip_id": trips["cheap"].id, "seat_number": 6},  # $28.00
        format="json",
    )
    ticket_id = booked.data["id"]

    # Rebook from $28.00 to $52.00 -> $24.00 (2400c) additional charge, no voucher
    res = client.post(
        f"/api/tickets/{ticket_id}/rebook/",
        {"new_trip_id": trips["expensive"].id, "new_seat_number": 11},
        format="json",
        HTTP_IDEMPOTENCY_KEY="rebook-higher-fare-001",
    )
    assert res.status_code == 200
    assert res.data["fare_difference_cents"] == 2400
    assert res.data["additional_charge_cents"] == 2400
    assert res.data["change_voucher"] is None

    trips["cheap"].refresh_from_db()
    trips["expensive"].refresh_from_db()
    assert trips["cheap"].available_seats == 36
    assert trips["expensive"].available_seats == 39


@pytest.mark.django_db
def test_rbac_blocks_passenger_from_agent_endpoints(passenger, agent, trips):
    p_client = make_authed_client(passenger)
    a_client = make_authed_client(agent)

    # Create a booking so an AuditLog entry exists
    p_client.post(
        "/api/tickets/",
        {"trip_id": trips["cheap"].id, "seat_number": 1},
        format="json",
    )

    assert p_client.get("/api/audit-logs/").status_code == 403

    agent_logs = a_client.get("/api/audit-logs/")
    assert agent_logs.status_code == 200
    assert len(agent_logs.data) == 1
    assert agent_logs.data[0]["action"] == "BOOKED"


@pytest.mark.django_db
def test_support_case_sla_breach_and_agent_resolution(passenger, agent):
    p_client = make_authed_client(passenger)
    a_client = make_authed_client(agent)

    created = p_client.post(
        "/api/support-cases/",
        {
            "category": "MISSED_BUS",
            "priority": "URGENT",
            "subject": "Missed connection",
            "description": "Bus departed from a different gate.",
        },
        format="json",
    )
    assert created.status_code == 201
    case_id = created.data["id"]

    # Passenger cannot PATCH support cases (agent-only)
    forbidden_patch = p_client.patch(
        f"/api/support-cases/{case_id}/",
        {"status": "RESOLVED"},
        format="json",
    )
    assert forbidden_patch.status_code == 403

    # Force SLA deadline into the past to verify breach detection
    case_obj = SupportCase.objects.get(pk=case_id)
    case_obj.sla_due_at = timezone.now() - timedelta(minutes=30)
    case_obj.save(update_fields=["sla_due_at"])

    breached_list = a_client.get("/api/support-cases/?breached=true")
    assert breached_list.status_code == 200
    assert len(breached_list.data) == 1
    assert breached_list.data[0]["is_sla_breached"] is True

    # Agent resolves case -> SLA breach clears automatically
    resolved = a_client.patch(
        f"/api/support-cases/{case_id}/",
        {
            "assign_to_me": True,
            "status": "RESOLVED",
            "resolution_note": "Rebooked onto next departure.",
        },
        format="json",
    )
    assert resolved.status_code == 200
    assert resolved.data["status"] == "RESOLVED"
    assert resolved.data["assigned_agent_email"] == "agent@test.com"
    assert resolved.data["is_sla_breached"] is False
    assert resolved.data["resolved_at"] is not None


@pytest.mark.django_db
def test_trip_list_hides_departed_trips(trips, settings):
    settings.DEMO_TRIP_TOP_UP = False
    departed = trips["cheap"]
    departed.departure_time = timezone.now() - timedelta(minutes=1)
    departed.save(update_fields=["departure_time"])

    response = APIClient().get("/api/trips/")

    assert response.status_code == 200
    assert {t["id"] for t in response.data} == {
        trips["mid"].id,
        trips["expensive"].id,
    }


@pytest.mark.django_db
def test_trip_list_replaces_departed_demo_trips_once(settings):
    settings.DEMO_TRIP_TOP_UP = True
    top_up_demo_trips()
    Trip.objects.update(departure_time=timezone.now() - timedelta(days=2))

    first = APIClient().get("/api/trips/")
    second = APIClient().get("/api/trips/")

    assert len(first.data) == len(DEMO_TRIP_SCHEDULE)
    assert [t["id"] for t in second.data] == [t["id"] for t in first.data]
    assert Trip.objects.count() == 2 * len(DEMO_TRIP_SCHEDULE)
    assert Trip.objects.filter(departure_time__gt=timezone.now()).count() == len(
        DEMO_TRIP_SCHEDULE
    )


@pytest.mark.django_db(transaction=True)
def test_concurrent_top_ups_do_not_duplicate_trips():
    def attempt_top_up(_):
        try:
            return top_up_demo_trips()
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=5) as executor:
        results = list(executor.map(attempt_top_up, range(5)))

    assert sum(results) == len(DEMO_TRIP_SCHEDULE)
    assert Trip.objects.count() == len(DEMO_TRIP_SCHEDULE)
