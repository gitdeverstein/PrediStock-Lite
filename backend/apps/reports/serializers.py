from rest_framework import serializers

from apps.core.models import PDFHistorique, GeneratedReport


class PDFHistoriqueSerializer(serializers.ModelSerializer):
    class Meta:
        model = PDFHistorique
        fields = '__all__'


class GeneratedReportSerializer(serializers.ModelSerializer):
    class Meta:
        model = GeneratedReport
        fields = '__all__'
