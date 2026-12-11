from django.db.models import Avg, Count
from rest_framework import serializers
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from apps.accounts.permissions import is_administrator
from apps.core.jobs import create_job
from apps.core.throttling import ProcessingThrottle
from .models import DataImport, ForecastRun, Modele, Prediction
from .overview import build_overview


class ExecutePipelineView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ProcessingThrottle]
    def post(self, request):
        class Input(serializers.Serializer):
            data_id = serializers.PrimaryKeyRelatedField(queryset=DataImport.objects.all())
            update = serializers.BooleanField(required=False)
        serializer = Input(data=request.data); serializer.is_valid(raise_exception=True)
        imported = serializer.validated_data['data_id']
        if imported.uploaded_by_id != request.user.pk and not is_administrator(request.user):
            raise PermissionDenied('Cet import appartient à un autre utilisateur.')
        job = create_job('import', request.user, {'data_id': imported.pk,
            **({'update': serializer.validated_data['update']} if 'update' in serializer.validated_data else {})})
        return Response({'job_id': str(job.pk), 'status': job.status}, status=202)


class RunPredictionView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ProcessingThrottle]
    def post(self, request):
        class Input(serializers.Serializer):
            horizon = serializers.IntegerField(min_value=1, max_value=365, default=30)
        serializer = Input(data=request.data); serializer.is_valid(raise_exception=True)
        job = create_job('forecast', request.user, serializer.validated_data)
        return Response({'job_id': str(job.pk), 'status': job.status}, status=202)


def latest_evaluations():
    run = ForecastRun.objects.filter(status__in=['DONE', 'PARTIAL']).order_by('-created_at').first()
    return run, Modele.objects.filter(run=run) if run else Modele.objects.none()


class ModeleListView(APIView):
    permission_classes = [IsAuthenticated]
    def get(self, request):
        run, evaluations = latest_evaluations()
        groups = evaluations.values('nom_modele').annotate(mae_avg=Avg('mae'), rmse_avg=Avg('rmse'),
            mape_avg=Avg('mape'), score_avg=Avg('score'), products=Count('product', distinct=True))
        return Response({'success': True, 'data': [{'name': item['nom_modele'], 'type': 'ML', 'status': 'active',
            'metrics': {'MAE': item['mae_avg'], 'RMSE': item['rmse_avg'], 'MAPE': item['mape_avg'], 'score_pondere': item['score_avg']},
            'lastTraining': run.created_at.isoformat(), 'run_id': str(run.pk), 'productCount': item['products'],
            'aggregation': 'Moyenne par produit pour la dernière exécution', 'predictions': []} for item in groups]})


class ModelePerformanceView(APIView):
    permission_classes = [IsAuthenticated]
    def get(self, request):
        run, evaluations = latest_evaluations()
        return Response({'activeModels': evaluations.values('nom_modele').distinct().count(),
            'meanScore': evaluations.aggregate(value=Avg('score'))['value'],
            'predictionsMade': Prediction.objects.filter(run=run).count() if run else 0,
            'trainingTime': (run.completed_at - run.created_at).total_seconds() if run and run.completed_at else 0,
            'run_id': str(run.pk) if run else None, 'aggregation': 'Moyenne des scores évalués ; ce score ne représente pas un taux de précision.'})


class ModelesOverviewView(APIView):
    """Fiabilité des prévisions pour la page « Modèles IA » : verdict, algorithmes comparés, produits en échec."""
    permission_classes = [IsAuthenticated]
    def get(self, request):
        return Response(build_overview())
