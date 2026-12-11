"""A factual answer is rendered only from executed, parameterized business queries."""
from django.db import connection, DatabaseError
from django.db.models import DecimalField, ExpressionWrapper, F, Sum
from django.utils import timezone
from rest_framework import serializers
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.forecasting.nlp_engine import NLPEngine
from apps.catalogue.models import Product
from apps.core import access

TOP_SALES_COLUMNS = ['Produit', 'Quantité vendue', 'Montant des lignes']


def top_sales(user):
    """Meilleures ventes livrées, limitées aux ventes que l'utilisateur peut lire (apps.core.access)."""
    amount = ExpressionWrapper(F('quantite') * F('prix_unitaire') - F('remise_applique'),
                               output_field=DecimalField(max_digits=18, decimal_places=2))
    rows = (access.visible_sale_lines(user)
            .filter(donnee_vente__status='Livré', produit__isnull=False)
            .values('produit_id', 'produit__name')
            .annotate(quantity=Sum('quantite'), amount=Sum(amount))
            .order_by('-quantity', 'produit_id')[:10])
    return TOP_SALES_COLUMNS, [(row['produit__name'], row['quantity'], row['amount']) for row in rows]


class Turn(serializers.Serializer):
    role = serializers.ChoiceField(choices=['user', 'assistant'])
    content = serializers.CharField(max_length=2000)


class ChatRequest(serializers.Serializer):
    message = serializers.CharField(max_length=2000)
    history = Turn(many=True, required=False, max_length=10)
    product_id = serializers.IntegerField(required=False, allow_null=True)


class ChatView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChatRequest(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        message = data['message']
        names = list(Product.objects.filter(is_active=True).values_list('name', flat=True))
        product = NLPEngine.extract_product(message, names)
        if not product and data.get('product_id'):
            product = Product.objects.filter(pk=data['product_id'], is_active=True).values_list('name', flat=True).first()
        if not product:
            for turn in reversed(data.get('history', [])):
                if turn['role'] == 'user':
                    product = NLPEngine.extract_product(turn['content'], names)
                    if product:
                        break
        query = message if not product or product.casefold() in message.casefold() else f'{message} {product}'
        intent = NLPEngine.detect_intent(message)
        if not intent and product:
            intent = 'STOCK'
        if not intent:
            if NLPEngine.is_conversational(message):
                return Response({'success': True, 'data': {'user_friendly_response':
                    'Bonjour ! Je peux consulter les stocks, ruptures, prévisions et meilleures ventes. Précisez un produit ou un indicateur.',
                    'kind': 'guidance', 'source': None, 'as_of': timezone.now().isoformat()}})
            return Response({'success': False, 'error': 'Précisez un produit et un indicateur : stock, rupture, prévision, ventes ou fournisseur.'}, status=422)
        try:
            if intent == 'TOP_SALES':
                # Ventes : uniquement par les règles de lecture centrales, jamais par une requête directe.
                columns, rows = top_sales(request.user)
            else:
                built = NLPEngine.build_sql(intent, query)
                if not built:
                    return Response({'success': False, 'error': 'Cette analyse n’est pas encore disponible.'}, status=422)
                with connection.cursor() as cursor:
                    cursor.execute(*built)
                    columns = [column[0] for column in cursor.description]
                    rows = cursor.fetchmany(30)
        except DatabaseError:
            return Response({'success': False, 'error': 'Les données métier sont temporairement indisponibles.'}, status=503)
        product_id = Product.objects.filter(name=product).values_list('pk', flat=True).first() if product else None
        return Response({'success': True, 'data': {
            'user_friendly_response': NLPEngine.format_response(intent, columns, rows),
            'kind': 'facts', 'source': 'PrediStock', 'as_of': timezone.now().isoformat(),
            'columns': columns, 'rows': rows, 'context': {'product_id': product_id, 'intent': intent},
        }})
