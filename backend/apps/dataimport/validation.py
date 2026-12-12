"""Contrôles entre lignes et entre feuilles : doublons, références, montants et stock."""
from collections import defaultdict
from decimal import Decimal

from .format import LIST_SEPARATOR
from .reading import Issue
from .stock import build_events, key, replay

#: (feuille, colonnes qui doivent être uniques ensemble)
UNIQUE = (
    ('Categories', ('nom',)), ('Fournisseurs', ('nom',)), ('Produits', ('sku',)), ('Produits', ('nom',)),
    ('Variantes', ('produit', 'designation')), ('Lots', ('reference',)), ('Achats', ('numero',)),
    ('Ventes', ('numero',)), ('Lignes_vente', ('vente', 'produit', 'variante')), ('Mouvements', ('reference',)),
    ('Remboursements', ('reference',)), ('Inventaires', ('reference',)),
    ('Lignes_inventaire', ('inventaire', 'produit', 'variante')),
)
#: (feuille, colonne, feuille visée, colonne visée)
REFERENCES = (
    ('Produits', 'categorie', 'Categories', 'nom'), ('Produits', 'fournisseur', 'Fournisseurs', 'nom'),
    ('Variantes', 'produit', 'Produits', 'sku'), ('Lots', 'produit', 'Produits', 'sku'),
    ('Seuils', 'produit', 'Produits', 'sku'), ('Achats', 'fournisseur', 'Fournisseurs', 'nom'),
    ('Lignes_achat', 'achat', 'Achats', 'numero'), ('Lignes_achat', 'produit', 'Produits', 'sku'),
    ('Lignes_vente', 'vente', 'Ventes', 'numero'), ('Lignes_vente', 'produit', 'Produits', 'sku'),
    ('Mouvements', 'produit', 'Produits', 'sku'), ('Mouvements', 'lot', 'Lots', 'reference'),
    ('Remboursements', 'produit', 'Produits', 'sku'),
    ('Lignes_inventaire', 'inventaire', 'Inventaires', 'reference'),
    ('Lignes_inventaire', 'produit', 'Produits', 'sku'),
)
VARIANT_SHEETS = ('Lignes_achat', 'Lignes_vente', 'Mouvements', 'Lignes_inventaire')
DOCUMENT_SHEETS = {'Vente': 'Ventes', 'Achat': 'Achats', 'Retour': 'Ventes', 'Remboursement': 'Remboursements'}


def validate(data):
    """`data` : sortie de `parse_sheets`, sans erreur de cellule. Renvoie la liste des erreurs."""
    issues = []
    issues += _duplicates(data)
    issues += _references(data)
    if issues:  # les contrôles suivants supposent des références justes
        return issues
    issues += _documents(data)
    issues += _refunds_and_payments(data)
    if issues:
        return issues
    final_stock, issues = replay(build_events(data))
    if issues:
        return issues
    for product in data['Produits']:
        expected = product['stock_final_attendu']
        if expected is not None and final_stock[key(product['sku'])] != expected:
            issues.append(Issue('Produits', product['_row'], 'stock_final_attendu',
                                f'Le stock calculé vaut {final_stock[key(product["sku"])]}, et non {expected}.'))
    return issues


def _duplicates(data):
    issues = []
    for sheet, columns in UNIQUE:
        seen = {}
        for record in data[sheet]:
            identity = tuple(key(record[column]) for column in columns)
            if identity in seen:
                issues.append(Issue(sheet, record['_row'], columns[-1],
                                    f'Doublon : déjà présent à la ligne {seen[identity]}.'))
            else:
                seen[identity] = record['_row']
    return issues


def _references(data):
    issues = []
    for sheet, column, target, target_column in REFERENCES:
        known = {key(record[target_column]) for record in data[target]}
        issues += [Issue(sheet, r['_row'], column, f'« {r[column]} » est absent de la feuille {target}.')
                   for r in data[sheet] if r[column] and key(r[column]) not in known]
    suppliers = {key(record['nom']) for record in data['Fournisseurs']}
    for product in data['Produits']:
        issues += [Issue('Produits', product['_row'], 'autres_fournisseurs',
                         f'« {name} » est absent de la feuille Fournisseurs.')
                   for name in split_list(product['autres_fournisseurs']) if key(name) not in suppliers]
    variants = {(key(r['produit']), key(r['designation'])) for r in data['Variantes']}
    for sheet in VARIANT_SHEETS:
        issues += [Issue(sheet, r['_row'], 'variante', f'Variante « {r["variante"]} » inconnue pour {r["produit"]}.')
                   for r in data[sheet]
                   if r['variante'] and (key(r['produit']), key(r['variante'])) not in variants]
    lots = {key(r['reference']): key(r['produit']) for r in data['Lots']}
    issues += [Issue('Mouvements', r['_row'], 'lot', 'Ce lot appartient à un autre produit.')
               for r in data['Mouvements']
               if r['lot'] and key(r['lot']) in lots and lots[key(r['lot'])] != key(r['produit'])]
    return issues


def split_list(value):
    return [part.strip() for part in (value or '').split(LIST_SEPARATOR) if part.strip()]


def _documents(data):
    issues = []
    for sheet, lines_sheet, link in (('Ventes', 'Lignes_vente', 'vente'), ('Achats', 'Lignes_achat', 'achat')):
        totals = defaultdict(Decimal)
        for line in data[lines_sheet]:
            gross = line['quantite'] * line['prix_unitaire']
            discount = line.get('remise') or 0
            if discount > gross:
                issues.append(Issue(lines_sheet, line['_row'], 'remise', 'La remise dépasse le montant de la ligne.'))
            totals[key(line[link])] += gross - discount
        for document in data[sheet]:
            number = key(document['numero'])
            if number not in totals:
                issues.append(Issue(sheet, document['_row'], 'numero', f'Aucune ligne dans {lines_sheet}.'))
                continue
            total = totals[number].quantize(Decimal('0.01'))
            if document['montant_total'] != total:
                issues.append(Issue(sheet, document['_row'], 'montant_total',
                                    f'La somme des lignes vaut {total}, et non {document["montant_total"]}.'))
            if document['montant_paye'] > document['montant_total']:
                issues.append(Issue(sheet, document['_row'], 'montant_paye', 'Le payé dépasse le total.'))
    issues += [Issue('Achats', r['_row'], 'livraison_actuelle', 'Obligatoire pour un achat livré.')
               for r in data['Achats'] if r['statut'] == 'Livré' and not r['livraison_actuelle']]
    return issues


def _refunds_and_payments(data):
    issues = []
    documents = {sheet: {key(r['numero']): r for r in data[sheet]} for sheet in ('Ventes', 'Achats')}
    refunded, automatic = defaultdict(Decimal), set()
    for refund in data['Remboursements']:
        row, kind = refund['_row'], refund['source_type']
        if not refund['document']:
            if kind != 'Retour':
                issues.append(Issue('Remboursements', row, 'document', f'Obligatoire pour la source {kind}.'))
            continue
        sheet = DOCUMENT_SHEETS[kind]
        document = documents[sheet].get(key(refund['document']))
        if document is None:
            issues.append(Issue('Remboursements', row, 'document', f'« {refund["document"]} » est absent de {sheet}.'))
            continue
        identity = (sheet, key(refund['document']))
        refunded[identity] += refund['montant']
        if refunded[identity] > document['montant_total']:
            issues.append(Issue('Remboursements', row, 'montant', 'Les remboursements dépassent le total du document.'))
        # L'application crée elle-même un remboursement « Vente » ou « Achat » par document : il doit être unique.
        if kind != 'Retour':
            if identity in automatic:
                issues.append(Issue('Remboursements', row, 'document',
                                    f'Un seul remboursement « {kind} » est possible par document.'))
            automatic.add(identity)
    refunds = {key(r['reference']): r for r in data['Remboursements']}
    paid = defaultdict(Decimal)
    for payment in data['Paiements']:
        kind, row = payment['document_type'], payment['_row']
        sheet = DOCUMENT_SHEETS[kind]
        target = (refunds if kind == 'Remboursement' else documents[sheet]).get(key(payment['document']))
        if target is None:
            issues.append(Issue('Paiements', row, 'document', f'« {payment["document"]} » est absent de {sheet}.'))
            continue
        identity = (sheet, key(payment['document']))
        paid[identity] += payment['montant']
        limit = target['montant' if kind == 'Remboursement' else 'montant_paye']
        if paid[identity] > limit:
            issues.append(Issue('Paiements', row, 'montant', f'Les paiements dépassent le montant payé ({limit}).'))
    return issues
