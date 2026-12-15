from django.contrib import admin
from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView

from core.views import (
    AuditLogListView,
    LoginView,
    MeView,
    RegisterView,
    SupportCaseListCreateView,
    SupportCaseUpdateView,
    TicketCancelToVoucherView,
    TicketListCreateView,
    TicketRebookView,
    TripListView,
    VoucherListView,
    health_check,
)

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health_check, name="health-check"),
    path("api/auth/register/", RegisterView.as_view(), name="auth-register"),
    path("api/auth/login/", LoginView.as_view(), name="auth-login"),
    path("api/auth/refresh/", TokenRefreshView.as_view(), name="auth-refresh"),
    path("api/auth/me/", MeView.as_view(), name="auth-me"),
    path("api/trips/", TripListView.as_view(), name="trip-list"),
    path("api/tickets/", TicketListCreateView.as_view(), name="ticket-list-create"),
    path(
        "api/tickets/<int:ticket_id>/cancel-to-voucher/",
        TicketCancelToVoucherView.as_view(),
        name="ticket-cancel-to-voucher",
    ),
    path(
        "api/tickets/<int:ticket_id>/rebook/",
        TicketRebookView.as_view(),
        name="ticket-rebook",
    ),
    path("api/vouchers/", VoucherListView.as_view(), name="voucher-list"),
    path("api/audit-logs/", AuditLogListView.as_view(), name="audit-log-list"),
    path(
        "api/support-cases/",
        SupportCaseListCreateView.as_view(),
        name="support-case-list-create",
    ),
    path(
        "api/support-cases/<int:case_id>/",
        SupportCaseUpdateView.as_view(),
        name="support-case-update",
    ),
]