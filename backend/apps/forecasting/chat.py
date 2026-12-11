"""A factual answer is rendered only from executed ORM queries (apps.forecasting.assistant)."""
from django.db import DatabaseError
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.catalogue.models import Category, Product, Supplier
from apps.core.throttling import ChatThrottle
from apps.forecasting.assistant import NameIndex, answer, responses, understand


class Turn(serializers.Serializer):
    role = serializers.ChoiceField(choices=['user', 'assistant'])
    content = serializers.CharField(max_length=2000)


class ChatRequest(serializers.Serializer):
    message = serializers.CharField(max_length=2000)
    history = Turn(many=True, required=False, max_length=10)
    product_id = serializers.IntegerField(required=False, allow_null=True)
    language = serializers.ChoiceField(choices=['fr', 'en'], required=False)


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
        language = data.get('language') or 'fr'
        try:
            understood = understand(data['message'], data.get('history', []), name_index(), data.get('product_id'), language)
            return Response({'success': True, 'data': answer.reply(understood, data['message'], request.user)})
        except DatabaseError:
            text = responses.TEXTS['en' if language == 'en' else 'fr']['unavailable']
            return Response({'success': False, 'error': text, 'reason': 'unavailable'}, status=503)
