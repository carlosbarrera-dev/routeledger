from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models
from django.db.models import Q


class UserManager(BaseUserManager):
    def create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError("An email address is required.")

        email = self.normalize_email(email)
        extra_fields.setdefault("role", User.Role.PASSENGER)
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("role", User.Role.AGENT)
        return self.create_user(email, password, **extra_fields)


class User(AbstractUser):
    class Role(models.TextChoices):
        PASSENGER = "PASSENGER", "Passenger"
        AGENT = "AGENT", "Agent"

    username = None
    email = models.EmailField(unique=True)
    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.PASSENGER,
    )

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    objects = UserManager()

    def __str__(self):
        return f"{self.email} ({self.role})"


class Trip(models.Model):
    origin = models.CharField(max_length=120)
    destination = models.CharField(max_length=120)
    departure_time = models.DateTimeField()
    price_cents = models.PositiveIntegerField()
    total_seats = models.PositiveIntegerField()
    available_seats = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["departure_time"]

    def __str__(self):
        return f"{self.origin} -> {self.destination} ({self.departure_time:%Y-%m-%d %H:%M})"


class Ticket(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        REBOOKED = "REBOOKED", "Rebooked"
        CANCELLED_VOUCHERED = "CANCELLED_VOUCHERED", "Cancelled (Vouchered)"

    pnr_code = models.CharField(max_length=12, unique=True, db_index=True)
    user = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name="tickets",
    )
    trip = models.ForeignKey(
        Trip,
        on_delete=models.PROTECT,
        related_name="tickets",
    )
    seat_number = models.PositiveIntegerField()
    status = models.CharField(
        max_length=25,
        choices=Status.choices,
        default=Status.ACTIVE,
    )
    price_paid_cents = models.PositiveIntegerField()
    voucher_applied_cents = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["trip", "seat_number"],
                condition=Q(status="ACTIVE"),
                name="unique_active_seat_per_trip",
            )
        ]

    def __str__(self):
        return f"{self.pnr_code} - Seat {self.seat_number} ({self.status})"


class Voucher(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        DEPLETED = "DEPLETED", "Depleted"
        EXPIRED = "EXPIRED", "Expired"

    code = models.CharField(max_length=20, unique=True, db_index=True)
    user = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name="vouchers",
    )
    source_ticket = models.ForeignKey(
        Ticket,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="generated_vouchers",
    )
    initial_amount_cents = models.PositiveIntegerField()
    remaining_amount_cents = models.PositiveIntegerField()
    status = models.CharField(
        max_length=15,
        choices=Status.choices,
        default=Status.ACTIVE,
    )
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.code} ({self.remaining_amount_cents}c remaining)"


class AuditLog(models.Model):
    class Action(models.TextChoices):
        BOOKED = "BOOKED", "Booked"
        REBOOKED = "REBOOKED", "Rebooked"
        REFUNDED = "REFUNDED", "Refunded"

    actor = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name="audit_logs",
    )
    ticket = models.ForeignKey(
        Ticket,
        on_delete=models.PROTECT,
        related_name="audit_logs",
    )
    action = models.CharField(max_length=20, choices=Action.choices)
    metadata = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.action} on {self.ticket.pnr_code} by {self.actor.email}"


class IdempotencyRecord(models.Model):
    key = models.CharField(max_length=100)
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="idempotency_records",
    )
    endpoint = models.CharField(max_length=120)
    status_code = models.PositiveSmallIntegerField()
    response_body = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["key", "user", "endpoint"],
                name="unique_idempotency_key_per_user_endpoint",
            )
        ]

    def __str__(self):
        return f"{self.key} ({self.endpoint})"


class SupportCase(models.Model):
    class Category(models.TextChoices):
        MISSED_BUS = "MISSED_BUS", "Missed Bus"
        VOUCHER_ISSUE = "VOUCHER_ISSUE", "Voucher Issue"
        REBOOK_HELP = "REBOOK_HELP", "Rebooking Assistance"
        REFUND_INQUIRY = "REFUND_INQUIRY", "Refund Inquiry"

    class Priority(models.TextChoices):
        LOW = "LOW", "Low"
        MEDIUM = "MEDIUM", "Medium"
        HIGH = "HIGH", "High"
        URGENT = "URGENT", "Urgent"

    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        IN_PROGRESS = "IN_PROGRESS", "In Progress"
        RESOLVED = "RESOLVED", "Resolved"

    case_number = models.CharField(max_length=16, unique=True, db_index=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name="support_cases",
    )
    assigned_agent = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_cases",
    )
    ticket = models.ForeignKey(
        Ticket,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="support_cases",
    )
    category = models.CharField(max_length=25, choices=Category.choices)
    priority = models.CharField(
        max_length=15,
        choices=Priority.choices,
        default=Priority.MEDIUM,
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.OPEN,
    )
    subject = models.CharField(max_length=160)
    description = models.TextField()
    resolution_note = models.TextField(blank=True, default="")
    sla_due_at = models.DateTimeField()
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sla_due_at"]

    def __str__(self):
        return f"{self.case_number} [{self.priority}] ({self.status})"