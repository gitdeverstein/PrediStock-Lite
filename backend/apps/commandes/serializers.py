from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from django.db import transaction
from decimal import Decimal
from collections import defaultdict
from .models import BonCommande, ContenuDans, DonneeVente, ProduitDonneeVente, Remboursement
from apps.catalogue.models import Product, ProduitDv
from apps.accounts.permissions import is_administrator


class PurchaseLineInput(serializers.Serializer):
    produit = serializers.PrimaryKeyRelatedField(queryset=Product.objects.all(), required=False, allow_null=True)
    produit_dv = serializers.PrimaryKeyRelatedField(queryset=ProduitDv.objects.all(), required=False, allow_null=True)
    quantite = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=Decimal('0.001'))
    prix_unitaire = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0'))

    def validate(self, attrs):
        variant = attrs.get('produit_dv')
        product = attrs.get('produit') or (variant.product if variant else None)
        if product is None or (variant and variant.product_id != product.pk):
            raise serializers.ValidationError('Produit ou variante invalide.')
        attrs['produit'] = product
        return attrs


class SaleLineInput(PurchaseLineInput):
    remise_applique = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0'), default=Decimal('0'))

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if attrs['remise_applique'] > attrs['quantite'] * attrs['prix_unitaire']:
            raise serializers.ValidationError('La remise dépasse le montant de la ligne.')
        return attrs


def validate_line_document(attrs, context, field, instance=None):
    document = attrs.get(field) or (getattr(instance, field) if instance else None)
    request = context.get('request')
    if request and document and not is_administrator(request.user) and document.utilisateur_id != request.user.pk:
        raise PermissionDenied('Ce document appartient à un autre utilisateur.')
    if instance and field in attrs and attrs[field] != getattr(instance, field):
        raise serializers.ValidationError('Une ligne ne peut pas changer de document.')
    return attrs


class ContenuDansSerializer(serializers.ModelSerializer):
    produit_name = serializers.SerializerMethodField()
    produit_dv_name = serializers.SerializerMethodField()

    def get_produit_name(self, obj):
        return obj.produit.name if obj.produit else "N/A"
    
    def get_produit_dv_name(self, obj):
        return obj.produit_dv.designation if obj.produit_dv else "N/A"

    montant_ligne = serializers.ReadOnlyField()
    product_name = serializers.ReadOnlyField(source='produit.name')

    class Meta:
        model = ContenuDans
        fields = [
            'id', 'bon_commande', 'produit', 'produit_dv', 'product_name', 'produit_name', 
            'produit_dv_name', 'quantite', 'prix_unitaire', 'montant_ligne'
        ]

    def validate_quantite(self, value):
        if value <= 0:
            raise serializers.ValidationError("La quantité doit être supérieure à 0.")
        return value

    def validate(self, attrs):
        return validate_line_document(attrs, self.context, 'bon_commande', self.instance)


class BonCommandeSerializer(serializers.ModelSerializer):
    lignes = ContenuDansSerializer(many=True, read_only=True)
    lignes_data = PurchaseLineInput(many=True, write_only=True, required=False)
    fournisseur_name = serializers.ReadOnlyField(source='fournisseur.name')
    utilisateur_name = serializers.SerializerMethodField()

    def get_utilisateur_name(self, obj):
        if not obj.utilisateur: return "Système"
        full_name = f"{obj.utilisateur.first_name} {obj.utilisateur.last_name}".strip()
        return full_name if full_name else obj.utilisateur.username
    
    class Meta:
        model = BonCommande
        fields = [
            'id', 'fournisseur', 'fournisseur_name', 'utilisateur', 'utilisateur_name',
            'numero_commande', 'status', 'statut_paiement', 'mode_paiement', 'montant_total', 'montant_paye',
            'date_commande', 'livraison_prevue', 'livraison_actuelle', 'lignes', 'lignes_data',
            'creer_le', 'update_at'
        ]
        read_only_fields = ['utilisateur']

    @transaction.atomic
    def create(self, validated_data):
        lignes_data = validated_data.pop('lignes_data', [])
        
        # Auto-generate numero_commande if default or empty
        if not validated_data.get('numero_commande') or validated_data.get('numero_commande') == 'BC-000000000':
            # Note: We can let the model handle this in save or use a better gen here
            pass

        bon = BonCommande.objects.create(**validated_data)

        total = 0
        for ligne in lignes_data:
            quantite = ligne.get('quantite', 1)
            prix = ligne.get('prix_unitaire', 0)
            product = ligne.get('produit')
            variant = ligne.get('produit_dv')
            
            # Auto-fill parent if missing
            if product is None and variant:
                product = variant.product

            ContenuDans.objects.create(
                bon_commande=bon,
                produit=product,
                produit_dv=variant,
                quantite=quantite,
                prix_unitaire=prix
            )
            total += (quantite * prix)
        
        if total > 0:
            bon.montant_total = total
            bon.save()
            
        return bon


class ProduitDonneeVenteSerializer(serializers.ModelSerializer):
    produit_name = serializers.SerializerMethodField()
    produit_dv_name = serializers.SerializerMethodField()

    def get_produit_name(self, obj):
        return obj.produit.name if obj.produit else "N/A"
    
    def get_produit_dv_name(self, obj):
        return obj.produit_dv.designation if obj.produit_dv else "N/A"

    montant_ligne = serializers.ReadOnlyField()
    product_name = serializers.ReadOnlyField(source='produit.name')

    class Meta:
        model = ProduitDonneeVente
        fields = [
            'id', 'donnee_vente', 'produit', 'produit_dv', 'produit_name', 'product_name',
            'produit_dv_name', 'quantite', 'prix_unitaire', 'remise_applique', 'montant_ligne'
        ]

    def validate(self, attrs):
        validate_line_document(attrs, self.context, 'donnee_vente', self.instance)
        if self.instance is None and ProduitDonneeVente.objects.filter(
            donnee_vente=attrs.get('donnee_vente'), produit=attrs.get('produit'),
            produit_dv=attrs.get('produit_dv'),
        ).exists():
            raise serializers.ValidationError('Cette ligne existe déjà ; modifiez sa quantité.')
        qty = attrs.get('quantite', getattr(self.instance, 'quantite', None))
        price = attrs.get('prix_unitaire', getattr(self.instance, 'prix_unitaire', None))
        discount = attrs.get('remise_applique', getattr(self.instance, 'remise_applique', Decimal('0')))
        if qty is not None and price is not None and discount > qty * price:
            raise serializers.ValidationError({'remise_applique': 'La remise dépasse le montant de la ligne.'})
        return validate_line_document(attrs, self.context, 'donnee_vente', self.instance)


class RemboursementSerializer(serializers.ModelSerializer):
    produit_name = serializers.ReadOnlyField(source='produit.name')

    class Meta:
        model = Remboursement
        fields = [
            'id', 'source_type', 'source_id', 'numero_transaction', 'produit', 
            'produit_name', 'quantite', 'montant', 'raison', 'date_remboursement', 
            'statut_reglement', 'notes'
        ]


class DonneeVenteSerializer(serializers.ModelSerializer):
    lignes = ProduitDonneeVenteSerializer(many=True, read_only=True)
    lignes_data = SaleLineInput(many=True, write_only=True, required=False)
    utilisateur_name = serializers.SerializerMethodField()

    def get_utilisateur_name(self, obj):
        if not obj.utilisateur: return "Système"
        full_name = f"{obj.utilisateur.first_name} {obj.utilisateur.last_name}".strip()
        return full_name if full_name else obj.utilisateur.username

    class Meta:
        model = DonneeVente
        fields = [
            'id', 'utilisateur', 'utilisateur_name', 'numero_vente', 
            'montant_total', 'montant_paye', 'remise_globale', 'statut_paiement', 
            'mode_paiement', 'segment_clientele', 'status', 'type_vente',
            'date_vente', 'delai_paiement', 'lignes', 'lignes_data', 'creer_le', 'update_at'
        ]
        read_only_fields = ['utilisateur']

    def validate(self, attrs):
        if self.instance is None and not attrs.get('lignes_data'):
            raise serializers.ValidationError({'lignes_data': 'Au moins une ligne de vente est requise.'})
        if self.instance and 'lignes_data' in attrs:
            raise serializers.ValidationError({'lignes_data': 'Modifiez les lignes depuis leur endpoint dédié.'})
        products, variants = defaultdict(Decimal), defaultdict(Decimal)
        variant_lines = set()
        for line in attrs.get('lignes_data', []):
            products[line['produit'].pk] += line['quantite']
            if line.get('produit_dv'):
                key = (line['produit'].pk, line['produit_dv'].pk)
                if key in variant_lines:
                    raise serializers.ValidationError({'lignes_data': 'Regroupez les quantités de la même variante sur une ligne.'})
                variant_lines.add(key)
                variants[line['produit_dv'].pk] += line['quantite']
        for pk, qty in products.items():
            if Product.objects.get(pk=pk).current_stock < qty:
                raise serializers.ValidationError({'lignes_data': 'Stock produit insuffisant pour le cumul des lignes.'})
        for pk, qty in variants.items():
            if ProduitDv.objects.get(pk=pk).nombre < qty:
                raise serializers.ValidationError({'lignes_data': 'Stock variante insuffisant pour le cumul des lignes.'})
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        lignes_data = validated_data.pop('lignes_data', [])
        
        # Auto-generate numero_vente
        if not validated_data.get('numero_vente'):
            import uuid
            validated_data['numero_vente'] = f"VT-{str(uuid.uuid4())[:8].upper()}"
            
        vente = DonneeVente.objects.create(**validated_data)
        
        total = 0
        for ligne in lignes_data:
            quantite = ligne.get('quantite', 1)
            prix = ligne.get('prix_unitaire', 0)
            remise = ligne.get('remise_applique', 0)
            product = ligne.get('produit')
            variant = ligne.get('produit_dv')

            ProduitDonneeVente.objects.create(
                donnee_vente=vente,
                produit=product,
                produit_dv=variant,
                quantite=quantite,
                prix_unitaire=prix,
                remise_applique=remise
            )
            total += (quantite * prix) - remise
            
        if total > 0:
            vente.montant_total = total
            vente.save()
            
        return vente
