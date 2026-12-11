"""A factual answer is rendered only from executed ORM queries (apps.forecasting.assistant)."""
import logging
import time

from django.conf import settings
from django.db import DatabaseError
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.throttling import ChatThrottle
from apps.forecasting.assistant import answer, names, responses, understand

logger = logging.getLogger('predistock.chat')


class Turn(serializers.Serializer):
    role = serializers.ChoiceField(choices=['user', 'assistant'])
    content = serializers.CharField(max_length=2000)


class ChatRequest(serializers.Serializer):
    message = serializers.CharField(max_length=2000)
    history = Turn(many=True, required=False, max_length=10)
    product_id = serializers.IntegerField(required=False, allow_null=True)
    language = serializers.ChoiceField(choices=['fr', 'en'], required=False)


class StepTimer:
    """Durée de chaque étape, journalisée et renvoyée dans la réponse en mode DEBUG uniquement."""

    def __init__(self):
        self.durations = {}

    def step(self, name, function, *args):
        start = time.perf_counter()
        try:
            return function(*args)
        finally:
            self.durations[name] = round((time.perf_counter() - start) * 1000, 2)

    def report(self, reply, intent):
        if settings.DEBUG:
            self.durations['total'] = round(sum(self.durations.values()), 2)
            logger.debug('chat intent=%s timings_ms=%s', intent, self.durations)
            reply['timings_ms'] = dict(self.durations)


class ChatView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ChatThrottle]

    def post(self, request):
        serializer = ChatRequest(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        language = data.get('language') or 'fr'
        timer = StepTimer()
        try:
            index = timer.step('index', names.name_index)
            understood = timer.step('understand', understand, data['message'], data.get('history', []), index,
                                    data.get('product_id'), language)
            reply = timer.step('answer', answer.reply, understood, data['message'], request.user, index)
            timer.report(reply, understood.intent)
            return Response({'success': True, 'data': reply})
        except DatabaseError:
            text = responses.TEXTS['en' if language == 'en' else 'fr']['unavailable']
            return Response({'success': False, 'error': text, 'reason': 'unavailable'}, status=503)
