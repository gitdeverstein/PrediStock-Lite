from django.db import models, transaction
from django.conf import settings
from django.utils import timezone


class HistoriqueInventaire(models.Model):
    date = models.DateTimeField(auto_now_add=True)
    utilisateur = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True, blank=True
    )
    etat = models.BooleanField(default=False)
    description = models.CharField(max_length=255, blank=True, default="Inventaire du mois")

    class Meta:
        ordering = ['-date']
        verbose_name = "Historique d'inventaire"
        verbose_name_plural = "Historiques d'inventaire"

    def __str__(self):
        return f"Inventaire du {self.date:%Y-%m-%d} — {self.utilisateur}"


class Inventaire(models.Model):
    produit = models.ForeignKey(
        'catalogue.ProduitDv',
        on_delete=models.SET_NULL,
        null=True, blank=True
    )
    # Nom du Product parent — renseigné quand produit=None (pas de ProduitDv)
    produit_cache = models.CharField(
        max_length=200,
        null=True, blank=True,
        verbose_name="Nom produit (cache)"
    )
    historique = models.ForeignKey(
        HistoriqueInventaire,
        on_delete=models.SET_NULL,
        null=True
    )
    quantite_theo = models.DecimalField(max_digits=12, decimal_places=3, default=0)
    quantite_phy = models.DecimalField(max_digits=12, decimal_places=3, default=0)
    ecart = models.DecimalField(max_digits=12, decimal_places=3, default=0)
 
    class Meta:
        verbose_name = "Inventaire"
        verbose_name_plural = "Inventaires"
 
    def __str__(self):
        return f"{self.produit or self.produit_cache} — écart: {self.ecart}"
 
    def calculer_ecart(self):
        self.ecart = self.quantite_theo - self.quantite_phy
        self.save()
 
    @classmethod
    def lancer_inventaire(cls, user, description="Inventaire du mois"):
        histo = HistoriqueInventaire.objects.create(
            utilisateur=user,
            description=description,
            etat=False
        )
        return histo
 
    def redresser(self, user):
        diff = float(self.quantite_phy) - float(self.quantite_theo)
        if diff != 0:
            from .services import record_movement
            from apps.catalogue.models import Product
            
            p_mere = None
            if self.produit:
                p_mere = self.produit.product
            elif self.produit_cache:
                p_mere = Product.objects.filter(name=self.produit_cache).first()
                
            record_movement(
                produit=p_mere,
                produit_dv=self.produit,
                quantity=abs(diff),
                movement_type='IN' if diff > 0 else 'OUT',
                utilisateur=user,
                reason=f"Redressement inventaire #{self.historique.id} ({self.historique.description})",
            )


class HistoriqueSeuilStock(models.Model):
    produit = models.ForeignKey(
        'catalogue.Product',
        on_delete=models.DO_NOTHING,
        null=True
    )
    utilisateur = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True, blank=True
    )
    ancien_seuil = models.IntegerField(null=True, blank=True, default=0)
    nouveau_seuil = models.IntegerField(null=True, blank=True, default=0)
    raison = models.TextField(null=True, blank=True)
    changer_le = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-changer_le']
        verbose_name = "Historique seuil stock"
        verbose_name_plural = "Historiques seuil stock"

    def __str__(self):
        return f"{self.produit} : {self.ancien_seuil} → {self.nouveau_seuil} ({self.changer_le:%Y-%m-%d})"


class MouvementStock(models.Model):
    class TypeMouvement(models.TextChoices):
        IN         = 'IN',         'Entrée'
        OUT        = 'OUT',        'Sortie'
        ADJUSTMENT = 'ADJUSTMENT', 'Ajustement'
        RETURN     = 'RETURN',     'Retour Client'
        SCRAP      = 'SCRAP',      'Rebut'
        ALLOCATION = 'ALLOCATION', 'Allocation'

    # Deux FK dans l'original (id_product + produit_dv) → unifiées :
    # produit     = Product (la fiche produit principale)
    # produit_dv  = ProduitDv (la variante/déclinaison du produit)
    produit = models.ForeignKey(
        'catalogue.Product',
        on_delete=models.SET_NULL,
        null=True,
        related_name='mouvements_stock',
        verbose_name="Produit"
    )
    produit_dv = models.ForeignKey(
        'catalogue.ProduitDv',
        on_delete=models.SET_NULL,
        null=True, blank=True,
        verbose_name="Variante produit"
    )
    utilisateur = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name='mouvements_effectues',
        verbose_name="Utilisateur responsable"
    )
    quantity = models.DecimalField(max_digits=12, decimal_places=3, verbose_name="Quantité")
    movement_type = models.CharField(
        max_length=32,
        choices=TypeMouvement.choices,
        verbose_name="Type de mouvement"
    )
    unit_price = models.DecimalField(
        max_digits=10, decimal_places=2,
        null=True, blank=True,
        verbose_name="Prix unitaire"
    )
    reason = models.TextField(null=True, blank=True, verbose_name="Raison")
    notes = models.TextField(null=True, blank=True, verbose_name="Notes")
    referrence = models.CharField(
        max_length=50, null=True, blank=True,
        verbose_name="Référence"
    )
    date = models.DateField(
        default=timezone.localdate,
        null=True, blank=True,
        verbose_name="Date du mouvement"
    )
    timestamp = models.DateTimeField(
        auto_now_add=True,
        verbose_name="Horodatage"
    )
    
    batch = models.ForeignKey(
        'catalogue.ProductBatch',
        null=True, blank=True,
        on_delete=models.SET_NULL,
        related_name='mouvements'
    )

    annule = models.OneToOneField(
        'self', null=True, blank=True, on_delete=models.PROTECT,
        related_name='annulation', editable=False,
    )


    class Meta:
        db_table = 'MOVEMENT_STOCK'
        ordering = ['-timestamp']
        verbose_name = "Mouvement de stock"
        verbose_name_plural = "Mouvements de stock"

    def __str__(self):
        return f"{self.movement_type} — {self.quantity} ({self.timestamp:%Y-%m-%d %H:%M})"
    

    @transaction.atomic
    def save(self, *args, **kwargs):
        from rest_framework.exceptions import ValidationError
        from .services import apply_movement

        creating = self._state.adding
        if not creating:
            original = type(self).objects.get(pk=self.pk)
            immutable = ('produit_id', 'produit_dv_id', 'quantity', 'movement_type', 'annule_id')
            if any(getattr(original, name) != getattr(self, name) for name in immutable):
                raise ValidationError("Annulez le mouvement et créez-en un nouveau pour modifier le stock.")
        if self.produit_id is None and self.produit_dv_id:
            self.produit_id = self.produit_dv.product_id
        # Hérite le prix unitaire du produit si non renseigné
        if self.unit_price is None and self.produit_id:
            self.unit_price = self.produit.price
        super().save(*args, **kwargs)
        if creating:
            apply_movement(self)
