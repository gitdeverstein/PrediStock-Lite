"""Texte des réponses, construit uniquement à partir des lignes lues en base."""
from datetime import date, datetime
from decimal import Decimal

EMPTY = {
    'STOCK': "Je n'ai trouvé aucun produit correspondant à votre recherche.",
    'RUPTURE': "Bonne nouvelle ! Aucune rupture de stock n'est détectée en ce moment.",
    'THRESHOLD': 'Tous les produits sont au-dessus de leur seuil minimum. Tout va bien !',
    'COUNT': 'Aucun produit actif trouvé.',
    'PRODUCTS': "Le catalogue est vide pour l'instant.",
    'CATEGORY': 'Aucune catégorie trouvée.',
    'SUPPLIER': 'Aucun fournisseur trouvé.',
    'PREDICTION': 'Pas de prédiction disponible pour le moment.',
    'TOP_SALES': 'Aucune donnée de vente disponible.',
    'RECOMMANDATION': 'Aucune recommandation disponible.',
}
INTRO = {
    'STOCK': 'Voici les niveaux de stock actuels :',
    'RUPTURE': 'Voici les produits actuellement en rupture de stock :',
    'THRESHOLD': 'Ces produits sont en dessous de leur seuil minimum :',
    'COUNT': 'Nombre de produits dans le catalogue :',
    'PRODUCTS': 'Voici les produits du catalogue :',
    'CATEGORY': 'Voici les catégories disponibles :',
    'SUPPLIER': 'Voici les informations fournisseurs :',
    'PREDICTION': 'Voici les prévisions de stock :',
    'TOP_SALES': 'Voici les produits les plus vendus (ventes livrées). Montants après remises de ligne ; remises globales non réparties :',
    'RECOMMANDATION': 'Voici les recommandations en cours :',
}
TOP_SALES_ASC = 'Voici les produits les moins vendus (ventes livrées). Montants après remises de ligne ; remises globales non réparties :'
GUIDANCE = 'Bonjour ! Je peux consulter les stocks, ruptures, prévisions et meilleures ventes. Précisez un produit ou un indicateur.'
NOT_UNDERSTOOD = 'Précisez un produit et un indicateur : stock, rupture, prévision, ventes ou fournisseur.'
NOT_AVAILABLE = 'Cette analyse n’est pas encore disponible.'
UNAVAILABLE = 'Les données métier sont temporairement indisponibles.'
LIMIT_NOTE = 20


def _cell(value):
    if value is None:
        return '—'
    if isinstance(value, float):
        return f'{value:,.2f}'
    if isinstance(value, (date, datetime)):
        return value.strftime('%d/%m/%Y')
    if isinstance(value, Decimal) and value == value.to_integral_value():
        return str(value.quantize(Decimal(1)))
    return str(value)


def facts(u, columns, rows):
    if not rows:
        return EMPTY.get(u.intent, 'Aucun résultat trouvé.')
    intro = TOP_SALES_ASC if u.intent == 'TOP_SALES' and u.entities.get('order') == 'asc' else INTRO.get(u.intent, f'Résultats ({len(rows)}) :')
    lines = [f'{intro}\n']
    for row in rows:
        lines.append('• ' + '  |  '.join(f'**{column}** : {_cell(value)}' for column, value in zip(columns, row)))
    if len(rows) >= LIMIT_NOTE:
        lines.append(f'\n_Affichage limité à {len(rows)} résultats._')
    return '\n'.join(lines)
