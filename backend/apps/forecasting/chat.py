"""A factual answer is rendered only from executed ORM queries (apps.forecasting.assistant)."""
from django.db import DatabaseError
from django.utils import timezone
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.catalogue.models import Category, Product, Supplier
from apps.core.throttling import ChatThrottle
from apps.forecasting.assistant import NameIndex, queries, responses, understand


class Turn(serializers.Serializer):
    role = serializers.ChoiceField(choices=['user', 'assistant'])
    content = serializers.CharField(max_length=2000)


class ChatRequest(serializers.Serializer):
    message = serializers.CharField(max_length=2000)
    history = Turn(many=True, required=False, max_length=10)
    product_id = serializers.IntegerField(required=False, allow_null=True)


def name_index():
    """Noms actifs connus du chat (mis en cache au lot d)."""
    return NameIndex.from_rows(
        products=Product.objects.filter(is_active=True).values_list('pk', 'name'),
        suppliers=Supplier.objects.filter(is_active=True).values_list('pk', 'name'),
        categories=Category.objects.filter(is_active=True).values_list('pk', 'name'),
    )


class ChatView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ChatThrottle]

    def post(self, request):
        serializer = ChatRequest(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        now = timezone.now().isoformat()
        try:
            understood = understand(data['message'], data.get('history', []), name_index(), data.get('product_id'))
            if understood.intent == 'HELP':
                return Response({'success': True, 'data': {'user_friendly_response': responses.GUIDANCE,
                                                           'kind': 'guidance', 'source': None, 'as_of': now}})
            if not understood.intent:
                return Response({'success': False, 'error': responses.NOT_UNDERSTOOD}, status=422)
            result = queries.run(understood, request.user)
            if result is None:
                return Response({'success': False, 'error': responses.NOT_AVAILABLE}, status=422)
            columns, rows = result
        except DatabaseError:
            return Response({'success': False, 'error': responses.UNAVAILABLE}, status=503)
        return Response({'success': True, 'data': {
            'user_friendly_response': responses.facts(understood, columns, rows),
            'kind': 'facts', 'source': 'PrediStock', 'as_of': now,
            'columns': columns, 'rows': rows,
            'context': {'product_id': understood.ids.get('product'), 'intent': understood.intent},
        }})
