import csv
import pandas as pd
import zipfile
from rest_framework import serializers
from .models import (
    Modele, DataImport, ExecutionPipeline,
    Prediction, RuptureStock, Recommandation,
)
from .schemas import PYDANTIC_MODELS

ALLOWED_EXTENSIONS = ['csv', 'json', 'xlsx', 'xls', 'parquet']
MAX_IMPORT_BYTES = 10 * 1024 * 1024
MAX_EXPANDED_BYTES = 100 * 1024 * 1024


class ModeleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Modele
        fields = '__all__'


class DataImportSerializer(serializers.ModelSerializer):
    file_uploaded = serializers.FileField(write_only=True)
    class Meta:
        model = DataImport
        fields = [
            'id', 'name', 'file_uploaded', 'status', 'target_table',
            'file_type', 'file_size', 'update_table', 'uploaded_at'
        ]
        read_only_fields = ['id', 'file_type', 'file_size', 'uploaded_at', 'status']

    def validate_target_table(self, value):
        allowed = list(PYDANTIC_MODELS.keys())
        if value not in allowed:
            raise serializers.ValidationError(
                f"Table '{value}' non autorisée. Choisissez parmi : {allowed}"
            )
        return value

    def validate_file_uploaded(self, file):
        if file.size > MAX_IMPORT_BYTES:
            raise serializers.ValidationError('Le fichier dépasse 10 Mo.')
        ext = file.name.split('.')[-1].lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise serializers.ValidationError(
                f"Extension '{ext}' non autorisée. Autorisées : {ALLOWED_EXTENSIONS}"
            )
        try:
            if ext == 'xlsx':
                with zipfile.ZipFile(file) as archive:
                    members = archive.infolist()
                    if len(members) > 1000 or sum(member.file_size for member in members) > MAX_EXPANDED_BYTES:
                        raise serializers.ValidationError('Le classeur décompressé dépasse la limite autorisée.')
                file.seek(0)
            if ext == 'csv':
                data_str = file.read().decode("utf-8")
                dialect = csv.Sniffer().sniff(data_str[:1024])
                file.seek(0)
                df = pd.read_csv(file, sep=dialect.delimiter)
            elif ext in ['xlsx', 'xls']:
                df = pd.read_excel(file)
            elif ext == 'json':
                df = pd.read_json(file)
            elif ext == 'parquet':
                df = pd.read_parquet(file)

            target_table = self.initial_data.get('target_table')
            if not target_table:
                raise serializers.ValidationError("Veuillez spécifier la table cible.")
            df.columns = df.columns.str.strip().str.lower()
            PydanticModel = PYDANTIC_MODELS[target_table]
            if not df.empty:
                try:
                    PydanticModel(**df.iloc[0].to_dict())
                except Exception as e:
                    raise serializers.ValidationError('Les colonnes ou valeurs du fichier ne correspondent pas au format attendu.') from e
        except serializers.ValidationError:
            raise
        except Exception as e:
            raise serializers.ValidationError('Fichier invalide ou illisible.') from e
        file.seek(0)
        return file

    def create(self, validated_data):
        file = validated_data.get('file_uploaded')
        validated_data['file_type'] = file.name.split('.')[-1].lower()
        validated_data['file_size'] = file.size
        return super().create(validated_data)


class ExecutionPipelineSerializer(serializers.ModelSerializer):
    class Meta:
        model = ExecutionPipeline
        fields = '__all__'


class PredictionSerializer(serializers.ModelSerializer):
    # Expose le nom du produit pour le frontend
    product_name = serializers.CharField(source='product.name', read_only=True)

    class Meta:
        model = Prediction
        fields = '__all__'


class RuptureStockSerializer(serializers.ModelSerializer):
    class Meta:
        model = RuptureStock
        fields = '__all__'


# ── Serializer imbriqué pour les détails produit ──────────────────────────────
class ProductDetailsSerializer(serializers.Serializer):
    name = serializers.CharField(source='product.name')
    current_stock = serializers.IntegerField(source='product.current_stock')

    def to_representation(self, instance):
        if instance.product:
            return {
                'name': instance.product.name,
                'current_stock': instance.product.current_stock,
            }
        return None


class RecommandationSerializer(serializers.ModelSerializer):
    # ← Champ calculé exposant name + current_stock du produit lié
    product_details = serializers.SerializerMethodField()
    donnee_appui = serializers.FileField(required=False, allow_null=True, write_only=True)

    def validate_donnee_appui(self, file):
        if file is None:
            return file
        return validate_support_file(file)

    class Meta:
        model = Recommandation
        fields = '__all__'

    def get_product_details(self, obj):
        if obj.product:
            return {
                'name': obj.product.name,
                'current_stock': obj.product.current_stock,
            }
        return None


def validate_support_file(file):
    if file.size > 10 * 1024 * 1024:
        raise serializers.ValidationError('Le fichier dépasse 10 Mo.')
    suffix = file.name.rsplit('.', 1)[-1].lower()
    header = file.read(12)
    file.seek(0)
    if suffix == 'pdf' and header.startswith(b'%PDF-'):
        import fitz
        try:
            with fitz.open(stream=file.read(), filetype='pdf') as document:
                if document.needs_pass or document.page_count < 1 or document.page_count > 500:
                    raise ValueError('Document non pris en charge')
        except Exception as exc:
            raise serializers.ValidationError('Document PDF invalide ou protégé.') from exc
        finally:
            file.seek(0)
        return file
    if suffix in ('jpg', 'jpeg', 'png'):
        from PIL import Image
        try:
            image = Image.open(file)
            image.verify()
            if image.format not in ({'JPEG'} if suffix in ('jpg', 'jpeg') else {'PNG'}):
                raise ValueError('Format incohérent')
        except Exception as exc:
            raise serializers.ValidationError('Image invalide.') from exc
        finally:
            file.seek(0)
        return file
    raise serializers.ValidationError('Utilisez un fichier PDF, PNG ou JPEG valide.')


class CreateRecommandationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Recommandation
        exclude = ['donnee_appui', 'creer_le', 'est_applique', 'appliquee_le']
