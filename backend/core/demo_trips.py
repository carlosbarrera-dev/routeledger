from datetime import timedelta

from django.db import connection, transaction
from django.utils import timezone

from .models import Trip

# (origin, destination, days_ahead, hour_utc, price_cents, total_seats)
# days_ahead must be at least 1 so a new trip always departs in the future.
DEMO_TRIP_SCHEDULE = [
    ("New York, NY", "Boston, MA", 1, 9, 3900, 40),
    ("New York, NY", "Boston, MA", 1, 15, 4500, 40),
    ("New York, NY", "Washington, DC", 2, 10, 4200, 40),
    ("Dallas, TX", "Austin, TX", 1, 8, 2900, 36),
    ("Dallas, TX", "Houston, TX", 2, 13, 3500, 36),
    ("Houston, TX", "San Antonio, TX", 2, 16, 2800, 36),
    ("Los Angeles, CA", "Las Vegas, NV", 3, 11, 5200, 45),
    ("Chicago, IL", "Detroit, MI", 3, 14, 4100, 40),
]

# Arbitrary app-wide key for the PostgreSQL advisory lock guarding top-ups
TOP_UP_LOCK_KEY = 727_001


def _missing_schedule_entries(now) -> list[tuple]:
    upcoming = set(
        Trip.objects.filter(departure_time__gt=now).values_list(
            "origin", "destination", "price_cents"
        )
    )
    return [
        entry
        for entry in DEMO_TRIP_SCHEDULE
        if (entry[0], entry[1], entry[4]) not in upcoming
    ]


def top_up_demo_trips() -> int:
    """Ensure every demo route has an upcoming departure. Returns trips created."""
    now = timezone.now()
    if not _missing_schedule_entries(now):
        return 0

    with transaction.atomic():
        # Serialize top-ups, then re-check, so parallel requests can't add duplicates
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(%s)", [TOP_UP_LOCK_KEY])

        base_day = now.replace(minute=0, second=0, microsecond=0)
        created = Trip.objects.bulk_create(
            Trip(
                origin=origin,
                destination=destination,
                departure_time=(base_day + timedelta(days=days_ahead)).replace(hour=hour),
                price_cents=price_cents,
                total_seats=seats,
                available_seats=seats,
            )
            for origin, destination, days_ahead, hour, price_cents, seats
            in _missing_schedule_entries(now)
        )
        return len(created)
