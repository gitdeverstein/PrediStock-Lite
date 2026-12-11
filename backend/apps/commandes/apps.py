from django.apps import AppConfig

class CommandesConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.commandes'

    def ready(self):
        import apps.commandes.signals  # noqa: F401
        from apps.core.access import register_document_models
        from .models import BonCommande, ContenuDans, DonneeVente, ProduitDonneeVente, Remboursement
        # Les règles de lecture (apps.core.access) s'appliquent à ces modèles.
        register_document_models(
            sale=DonneeVente, sale_line=ProduitDonneeVente,
            purchase=BonCommande, purchase_line=ContenuDans, refund=Remboursement,
        )