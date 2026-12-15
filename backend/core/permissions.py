from rest_framework.permissions import BasePermission

from .models import User


class IsAgent(BasePermission):
    message = "Agent role is required to access this resource."

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == User.Role.AGENT
        )