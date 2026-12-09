from django.db import connection
from django.db.utils import OperationalError
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response


@api_view(["GET"])
def health_check(request):
    try:
        connection.ensure_connection()
        return Response(
            {"status": "ok", "db": "connected"},
            status=status.HTTP_200_OK,
        )
    except OperationalError:
        return Response(
            {"status": "error", "db": "disconnected"},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )