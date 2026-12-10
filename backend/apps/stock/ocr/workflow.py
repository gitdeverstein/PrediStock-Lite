from decimal import Decimal
from difflib import SequenceMatcher
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import ValidationError, PermissionDenied
from apps.accounts.models import User
from apps.accounts.permissions import is_administrator
from apps.stock.models import HistoriqueInventaire
from apps.catalogue.models import Product, ProduitDv
from .extraction import process_pdf
from .matching import _find_or_create_inventaire_line


def open_inventory(history_id, user_id, lock=False):
    try:
        history_id = int(history_id)
    except (TypeError, ValueError):
        raise ValidationError('Un identifiant d’inventaire est requis.')
    histories = HistoriqueInventaire.objects.select_for_update() if lock else HistoriqueInventaire.objects.all()
    history = get_object_or_404(histories, pk=history_id)
    if history.etat:
        raise ValidationError('Cet inventaire est clôturé.')
    user = User.objects.get(pk=user_id)
    if history.utilisateur_id != user.pk and not is_administrator(user):
        raise PermissionDenied('Cet inventaire appartient à un autre utilisateur.')
    return history


def extract_draft(params, user_id):
    history = open_inventory(params['historique_id'], user_id)
    rows = process_pdf(params['file_path'])
    if not rows:
        raise ValidationError('Aucune quantité exploitable détectée. Vérifiez le document ou le service OCR.')
    # A name may identify several variants; never collapse them into one dictionary entry.
    catalog = [(p.name, p.pk, None) for p in Product.objects.filter(is_active=True)]
    catalog += [(f'{v.product.name} {v.designation}', v.product_id, v.pk)
                for v in ProduitDv.objects.select_related('product').filter(product__is_active=True)]
    proposals = []
    for index, row in enumerate(rows):
        name = str(row.get('produit_mere', '')).strip()
        ranked = sorted([(SequenceMatcher(None, name.casefold(), label.casefold()).ratio(), label, pid, vid)
                         for label, pid, vid in catalog], reverse=True, key=lambda value: value[0])
        candidate = ranked[0] if ranked else None
        unambiguous = candidate and (len(ranked) == 1 or candidate[0] > ranked[1][0])
        quantity = Decimal(str(row['qte_physique']))
        if not quantity.is_finite() or quantity < 0:
            raise ValidationError(f'Quantité invalide à la ligne {index + 1}.')
        proposals.append({'index': index, 'label': name, 'quantity': str(quantity),
            'product_id': candidate[2] if unambiguous and candidate[0] >= .85 else None,
            'variant_id': candidate[3] if unambiguous and candidate[0] >= .85 else None,
            'confidence': round(candidate[0], 3) if candidate else 0,
            'candidates': [{'label': r[1], 'product_id': r[2], 'variant_id': r[3]} for r in ranked[:5]]})
    return {'status': 'NEEDS_REVIEW', 'historique_id': history.pk, 'proposals': proposals,
            'message': 'Vérifiez les produits et les quantités avant validation.'}


@transaction.atomic
def confirm_draft(job, items, user):
    history = open_inventory(job.params['historique_id'], user.pk, lock=True)
    job = type(job).objects.select_for_update().get(pk=job.pk)
    if job.status != 'NEEDS_REVIEW':
        raise ValidationError('Ce document a déjà été validé ou ne peut pas être confirmé.')
    proposals = job.result.get('proposals', [])
    if not all(isinstance(item, dict) for item in items):
        raise ValidationError('Lignes de validation invalides.')
    if len(items) != len(proposals) or {i.get('index') for i in items} != set(range(len(proposals))):
        raise ValidationError('Chaque ligne doit être validée ou explicitement ignorée.')
    applied = 0
    for item in items:
        if item.get('skip') is True:
            continue
        product = get_object_or_404(Product, pk=item.get('product_id'), is_active=True)
        variant = get_object_or_404(ProduitDv, pk=item['variant_id'], product=product) if item.get('variant_id') else None
        try:
            quantity = Decimal(str(item['quantity']))
        except (ValueError, KeyError, TypeError, ArithmeticError):
            raise ValidationError('Quantité invalide.')
        if not quantity.is_finite() or quantity < 0 or quantity > Decimal('999999999.999'):
            raise ValidationError('Quantité hors limites.')
        match = {'type': 'produitdv' if variant else 'product', 'instance': variant or product, 'product': product}
        _find_or_create_inventaire_line(history, match, quantity)
        applied += 1
    job.result = {**job.result, 'applied': applied, 'confirmed_by': user.pk}
    job.status = 'DONE'
    job.save(update_fields=['result', 'status'])
    return job.result


def process_pdf_async(file_path, historique_id, user_id):
    """Legacy entry point now produces a reviewable draft and never writes counts."""
    return extract_draft({'file_path': file_path, 'historique_id': historique_id}, user_id)
