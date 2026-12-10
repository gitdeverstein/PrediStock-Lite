import csv
import traceback
import hashlib, json
import pandas as pd
from django.apps import apps
from django.db import transaction
from django.db.models import ForeignKey
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.catalogue.signals import product_stock_level_set, variant_stock_level_set

from .models import DataImport, ExecutionPipeline, ImportRow
from .model_mapping import MODEL_MAPPING
from .schemas import PYDANTIC_MODELS

# Champs de niveau de stock importés : convertis en mouvements, jamais écrits directement.
STOCK_LEVEL_FIELDS = {'catalogue.Product': ('current_stock',), 'catalogue.ProduitDv': ('nombre',)}


# ─── ETLRunner (version principale) ─────────────────────────
class ETLRunner:
    def __init__(self, data_id: str = None, update=None):
        self.data_id = data_id
        self.update = update
        self.errors = []
        self.user_id = None

    def extract(self, file_path, file_type):
        if file_type == 'csv':
            with open(file_path, "rb") as f:
                data_str = f.read().decode("utf-8", errors="replace")
            sample = data_str[:1024]
            dialect = csv.Sniffer().sniff(sample)
            sep = dialect.delimiter
            df = pd.read_csv(file_path, sep=sep)
        elif file_type in ['xlsx', 'xls']:
            df = pd.read_excel(file_path)
        elif file_type == 'json':
            df = pd.read_json(file_path)
        elif file_type == 'parquet':
            df = pd.read_parquet(file_path)
        else:
            raise ValueError("Format de fichier non supporté")
        return df

    def transform(self, df):
        df.columns = df.columns.str.strip().str.lower()
        df = df.drop_duplicates()
        if df.empty:
            raise ValueError('Le fichier ne contient aucune ligne à importer.')
        return df

    @staticmethod
    def resolve_fks_grouped(row: dict, fk_models: dict, field_mapping: dict):
        grouped = {}
        resolved_fk = {}
        normal_fields = {}

        for col, value in row.items():
            if "__" in col:
                table_name, field_name = col.split("__", 1)
                grouped.setdefault(table_name, {})[field_name] = value
            else:
                normal_fields[col] = value

        for alias, model_path in fk_models.items():
            if alias not in grouped:
                continue
            app_label, model_name = model_path.split(".")
            ModelClass = apps.get_model(app_label, model_name)
            values = grouped[alias] or {}
            clean_values = {k: v for k, v in values.items() if v not in [None, ""]}

            if not clean_values:
                obj = None
            else:
                obj, _ = ModelClass.objects.get_or_create(**clean_values)

            for field, fk_alias in field_mapping.items():
                if fk_alias == alias:
                    resolved_fk[field] = obj

        return resolved_fk, normal_fields

    def apply_stock_level(self, obj, value, created):
        from apps.accounts.models import User
        user = User.objects.filter(pk=self.user_id).first() if self.user_id else None
        if obj._meta.label == 'catalogue.Product':
            product_stock_level_set.send(sender=type(self), product=obj, quantity=value, user=user, initial=created)
        else:
            variant_stock_level_set.send(sender=type(self), variant=obj, quantity=value, user=user)

    def load(self, df, django_model, modele_name):
        pydantic_model = PYDANTIC_MODELS[modele_name]
        fk_models = getattr(pydantic_model.Config, 'fk_apps', {}) or {}
        field_mapping = getattr(pydantic_model.Config, 'field_mapping', {}) or {}
        total = success = fail = 0
        self.errors = []
        for index, (_, row) in enumerate(df.iterrows(), start=1):
            total += 1
            fingerprint = hashlib.sha256(json.dumps(row.to_dict(), sort_keys=True, default=str).encode()).hexdigest()
            tracked = ImportRow.objects.filter(source_id=self.data_id, fingerprint=fingerprint).first() if self.data_id else None
            if tracked and tracked.status == 'DONE':
                success += 1
                continue
            try:
                with transaction.atomic():
                    validated = pydantic_model(**row.to_dict()).model_dump()
                    if modele_name == 'generer':
                        from apps.catalogue.models import Product
                        from apps.stock.services import record_movement
                        from apps.accounts.models import User
                        product = Product.objects.get(name__iexact=validated['Product__name'])
                        obj = record_movement(produit=product,
                            movement_type=validated['MouvementStock__movement_type'],
                            date=validated['MouvementStock__date'], quantity=validated['MouvementStock__quantity'],
                            utilisateur_id=self.user_id, reason='Import de mouvements')
                    else:
                        resolved, normal = self.resolve_fks_grouped(validated, fk_models, field_mapping)
                        allowed = {field.name for field in django_model._meta.fields}
                        final = {key: value for key, value in {**resolved, **normal}.items() if value is not None and key in allowed}
                        unique = {field.name: final[field.name] for field in django_model._meta.fields if field.unique and field.name in final}
                        # Le niveau de stock n'est jamais écrit directement : il devient un mouvement.
                        stock_field = STOCK_LEVEL_FIELDS.get(django_model._meta.label)
                        stock_value = final.pop(stock_field[0], None) if stock_field else None
                        created = True
                        if self.update and unique:
                            obj, created = django_model.objects.update_or_create(**unique, defaults={k:v for k,v in final.items() if k not in unique})
                        else:
                            obj = django_model.objects.create(**final)
                        if stock_value is not None:
                            self.apply_stock_level(obj, stock_value, created)
                    if self.data_id:
                        ImportRow.objects.update_or_create(source_id=self.data_id, fingerprint=fingerprint,
                            defaults={'row_number': index, 'status': 'DONE', 'error': '', 'object_id': obj.pk})
                success += 1
            except Exception as error:
                fail += 1
                self.errors.append({'row': index, 'error': str(error)})
                if self.data_id:
                    ImportRow.objects.update_or_create(source_id=self.data_id, fingerprint=fingerprint,
                        defaults={'row_number': index, 'status': 'FAILED', 'error': str(error)})
        return total, success, fail

    def run(self):
        if not self.data_id:
            raise ValidationError("Le paramètre 'data_id' est requis.")

        file_object = get_object_or_404(DataImport, id=self.data_id)
        self.update = file_object.update_table if self.update is None else self.update

        if file_object.status == "DONE":
            return {"status": "success", "data": None, "message": "Ce fichier a déjà été importé."}

        django_model = MODEL_MAPPING.get(file_object.target_table)
        if not django_model:
            raise Exception(f"Modèle inconnu : {file_object.target_table}")

        pipeline = ExecutionPipeline.objects.create(
            name=file_object,
            description=f"Pipeline pour le fichier {file_object.name}",
            status="RUNNING",
            commence_le=timezone.now()
        )

        try:
            df = self.extract(file_object.file_uploaded.path, file_object.file_type)
            df_transformed = self.transform(df)
            total, success, fail = self.load(df_transformed, django_model, file_object.target_table)

            file_object.status = "DONE" if fail == 0 else ("PARTIAL" if success else "FAILED")
            file_object.save(update_fields=["status"])

            pipeline.status = "DONE" if fail == 0 else "ERR"
            pipeline.enregistrement_traite = total
            pipeline.enregistrement_reussi = success
            pipeline.enregistrement_echoue = fail
            pipeline.complete_le = timezone.now()
            pipeline.save()

            return {
                "status": "success" if fail == 0 else ("partial_success" if success else "error"),
                "data": {"pipeline_id": pipeline.id, "total": total, "success": success, "fail": fail, "errors": self.errors},
                "message": f"ETL terminé pour la table {file_object.target_table}!"
            }

        except Exception as e:
            file_object.status = "FAILED"
            file_object.save(update_fields=["status"])
            pipeline.status = "ERR"
            pipeline.journal_execution = traceback.format_exc()
            pipeline.complete_le = timezone.now()
            pipeline.save()
            return {"status": "error", "message": f"Échec de l'ETL : {str(e)}"}


# Note: ETLRunner2 was removed — ETLRunner above is the canonical version.

def run_import(params, user_id):
    runner = ETLRunner(data_id=params['data_id'], update=params.get('update'))
    runner.user_id = user_id
    result = runner.run()
    status = {'success': 'DONE', 'partial_success': 'PARTIAL', 'error': 'FAILED'}[result['status']]
    return {**result, 'status': status}
