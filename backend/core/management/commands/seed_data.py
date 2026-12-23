from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone

from core.demo_trips import top_up_demo_trips
from core.models import SupportCase, Ticket, Voucher

User = get_user_model()


class Command(BaseCommand):
    help = "Seed demo users, bus trips, voucher, and sample SLA support cases."

    def handle(self, *args, **options):
        agent, created = User.objects.get_or_create(
            email="agent@routeledger.com",
            defaults={"role": User.Role.AGENT, "is_staff": True},
        )
        if created:
            agent.set_password("AgentPass123!")
            agent.save()

        passenger, created = User.objects.get_or_create(
            email="passenger@routeledger.com",
            defaults={"role": User.Role.PASSENGER},
        )
        if created:
            passenger.set_password("PassengerPass123!")
            passenger.save()

        created_count = top_up_demo_trips()

        Voucher.objects.get_or_create(
            code="DEMO50",
            defaults={
                "user": passenger,
                "initial_amount_cents": 5000,
                "remaining_amount_cents": 5000,
                "status": Voucher.Status.ACTIVE,
                "expires_at": timezone.now() + timedelta(days=90),
            },
        )

        sample_ticket = Ticket.objects.filter(user=passenger).first()
        now = timezone.now()

        SupportCase.objects.get_or_create(
            case_number="SUP-DEMO01",
            defaults={
                "created_by": passenger,
                "ticket": sample_ticket,
                "category": SupportCase.Category.MISSED_BUS,
                "priority": SupportCase.Priority.URGENT,
                "status": SupportCase.Status.OPEN,
                "subject": "Missed morning departure due to gate change",
                "description": "Arrived at terminal 15 minutes early but gate signage was outdated. Requesting next available departure.",
                "sla_due_at": now - timedelta(hours=1),
            },
        )

        SupportCase.objects.get_or_create(
            case_number="SUP-DEMO02",
            defaults={
                "created_by": passenger,
                "assigned_agent": agent,
                "ticket": sample_ticket,
                "category": SupportCase.Category.VOUCHER_ISSUE,
                "priority": SupportCase.Priority.HIGH,
                "status": SupportCase.Status.IN_PROGRESS,
                "subject": "Verify partial voucher balance after rebooking",
                "description": "Need confirmation that remaining voucher credit will stay active for 180 days.",
                "sla_due_at": now + timedelta(hours=4),
            },
        )

        SupportCase.objects.get_or_create(
            case_number="SUP-DEMO03",
            defaults={
                "created_by": passenger,
                "assigned_agent": agent,
                "ticket": sample_ticket,
                "category": SupportCase.Category.REBOOK_HELP,
                "priority": SupportCase.Priority.MEDIUM,
                "status": SupportCase.Status.RESOLVED,
                "subject": "Seat reassignment request",
                "description": "Needed window seat closer to the front of the coach.",
                "resolution_note": "Moved passenger to Seat 4 and verified ticket PNR.",
                "sla_due_at": now + timedelta(hours=12),
                "resolved_at": now - timedelta(hours=2),
            },
        )

        self.stdout.write(
            self.style.SUCCESS(
                f"Seed complete: demo users, voucher, 3 support cases ready; {created_count} new trips added."
            )
        )