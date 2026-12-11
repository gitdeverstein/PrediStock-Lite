"""Textes des réponses (fr/en), construits uniquement à partir des lignes et totaux lus en base."""
import re
from datetime import date, datetime
from decimal import Decimal

from django.utils import timezone

SHOWN_IN_TEXT = 10
MONEY_COLUMNS = {'price', 'value', 'amount', 'line_amount'}
TRANSLATED_COLUMNS = {'status', 'verdict', 'movement_type', 'priority', 'refund_type', 'settlement', 'period'}

LABELS = {
    'fr': {
        'product': 'Produit', 'stock': 'Stock actuel', 'threshold': 'Seuil minimum', 'status': 'Statut', 'gap': 'Écart',
        'count': 'Nombre total de produits actifs', 'category': 'Catégorie', 'price': 'Prix (Ar)',
        'product_count': 'Nombre de produits', 'total_stock': 'Stock total', 'supplier': 'Fournisseur',
        'lead_time': 'Délai annoncé (jours)', 'products_supplied': 'Produits fournis', 'date': 'Date',
        'forecast_stock': 'Stock prévu', 'quantity_sold': 'Quantité vendue', 'line_amount': 'Montant des lignes (Ar)',
        'type': 'Type', 'suggested_qty': 'Quantité suggérée', 'priority': 'Priorité', 'value': 'Valeur (Ar)',
        'movement_type': 'Mouvement', 'quantity': 'Quantité', 'reason': 'Motif', 'last_movement': 'Dernier mouvement',
        'period': 'Période', 'sales_count': 'Nombre de ventes', 'amount': 'Montant (Ar)', 'orders': 'Bons de commande',
        'refund_type': 'Origine', 'settlement': 'Règlement', 'measured_delay': 'Délai constaté (jours)',
        'rupture_date': 'Rupture prévue le', 'lowest_forecast': 'Stock prévu minimum', 'verdict': 'Verdict',
        'created': 'Créée le', 'alert_type': 'Alerte',
    },
    'en': {
        'product': 'Product', 'stock': 'Current stock', 'threshold': 'Minimum threshold', 'status': 'Status', 'gap': 'Gap',
        'count': 'Active products', 'category': 'Category', 'price': 'Price (Ar)', 'product_count': 'Products',
        'total_stock': 'Total stock', 'supplier': 'Supplier', 'lead_time': 'Stated lead time (days)',
        'products_supplied': 'Products supplied', 'date': 'Date', 'forecast_stock': 'Forecast stock',
        'quantity_sold': 'Quantity sold', 'line_amount': 'Line amount (Ar)', 'type': 'Type',
        'suggested_qty': 'Suggested quantity', 'priority': 'Priority', 'value': 'Value (Ar)',
        'movement_type': 'Movement', 'quantity': 'Quantity', 'reason': 'Reason', 'last_movement': 'Last movement',
        'period': 'Period', 'sales_count': 'Sales', 'amount': 'Amount (Ar)', 'orders': 'Purchase orders',
        'refund_type': 'Source', 'settlement': 'Settlement', 'measured_delay': 'Measured delay (days)',
        'rupture_date': 'Stock-out expected on', 'lowest_forecast': 'Lowest forecast stock', 'verdict': 'Verdict',
        'created': 'Created on', 'alert_type': 'Alert',
    },
}
VALUES = {
    'fr': {
        'ok': 'OK', 'below_threshold': 'Attention - sous le seuil', 'out_of_stock': 'Stock épuisé',
        'predicted': 'Rupture prévue', 'applied': 'Appliquée', 'pending': 'En attente',
        'out_now': 'Déjà en rupture', 'rupture_expected': 'Rupture prévue', 'enough': 'Stock suffisant',
        'no_forecast': 'Pas de prévision', 'IN': 'Entrée', 'OUT': 'Sortie', 'ADJUSTMENT': 'Ajustement',
        'RETURN': 'Retour client', 'SCRAP': 'Rebut', 'ALLOCATION': 'Allocation', 'HAUTE': 'Haute',
        'MOYENNE': 'Moyenne', 'BASSE': 'Basse', 'critique': 'Critique', 'haute': 'Haute', 'secondaire': 'Secondaire',
    },
    'en': {
        'ok': 'OK', 'below_threshold': 'Warning - below threshold', 'out_of_stock': 'Out of stock',
        'predicted': 'Stock-out expected', 'applied': 'Applied', 'pending': 'Pending', 'out_now': 'Already out of stock',
        'rupture_expected': 'Stock-out expected', 'enough': 'Enough stock', 'no_forecast': 'No forecast',
        'IN': 'In', 'OUT': 'Out', 'ADJUSTMENT': 'Adjustment', 'RETURN': 'Customer return', 'SCRAP': 'Scrap',
        'ALLOCATION': 'Allocation', 'HAUTE': 'High', 'MOYENNE': 'Medium', 'BASSE': 'Low', 'critique': 'Critical',
        'haute': 'High', 'secondaire': 'Minor', 'Livré': 'Delivered', 'En attente': 'Pending', 'Annulé': 'Cancelled',
        'Réglé': 'Settled', 'Non réglé': 'Unsettled', 'Achat': 'Purchase', 'Vente': 'Sale', 'Retour': 'Return',
    },
}
MONTH_NAMES = {
    'fr': ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre',
           'novembre', 'décembre'],
    'en': ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
           'November', 'December'],
}
PERIODS = {
    'fr': {'today': "aujourd'hui", 'yesterday': 'hier', 'tomorrow': 'demain', 'this_week': 'cette semaine',
           'last_week': 'la semaine dernière', 'next_week': 'la semaine prochaine', 'this_month': 'ce mois-ci',
           'last_month': 'le mois dernier', 'this_year': 'cette année', 'since_monday': 'depuis lundi',
           'last_days': 'sur les {n} derniers jours', 'next_days': 'dans les {n} prochains jours', 'month': 'en {month}'},
    'en': {'today': 'today', 'yesterday': 'yesterday', 'tomorrow': 'tomorrow', 'this_week': 'this week',
           'last_week': 'last week', 'next_week': 'next week', 'this_month': 'this month', 'last_month': 'last month',
           'this_year': 'this year', 'since_monday': 'since Monday', 'last_days': 'over the last {n} days',
           'next_days': 'in the next {n} days', 'month': 'in {month}'},
}

INTRO = {
    'fr': {
        'STOCK': 'Voici les niveaux de stock actuels :',
        'RUPTURE': 'Voici les produits en rupture de stock, actuelle ou prévue :',
        'THRESHOLD': 'Ces produits sont en dessous de leur seuil minimum :',
        'COUNT': 'Nombre de produits dans le catalogue :',
        'PRODUCTS': 'Voici les produits du catalogue :',
        'CATEGORY': 'Voici les catégories :',
        'SUPPLIER': 'Voici les informations fournisseurs :',
        'PREDICTION': 'Voici les prévisions de stock{period} :',
        'TOP_SALES': ('Voici les produits les plus vendus{period} (ventes livrées). '
                      'Montants après remises de ligne ; remises globales non réparties :'),
        'TOP_SALES_ASC': ('Voici les produits les moins vendus{period} (ventes livrées). '
                          'Montants après remises de ligne ; remises globales non réparties :'),
        'RECOMMANDATION': 'Voici les recommandations :',
        'STOCK_VALUE': 'Valeur du stock (stock actuel × prix) :',
        'MOVEMENTS': 'Voici les derniers mouvements de stock{period} :',
        'DORMANT': 'Produits sans aucun mouvement depuis {days} jours :',
        'COMPARE': 'Comparaison des ventes livrées :',
        'SALES': 'Ventes{period}, par statut :',
        'PURCHASES': 'Bons de commande{period}, par statut :',
        'ALERTS': 'Voici les alertes non résolues :',
        'REFUNDS': 'Voici les remboursements{period} :',
        'SUPPLIER_PERF': 'Délais et volumes par fournisseur{period} (bons de commande visibles) :',
        'SHORTAGE_RISK': 'Produits dont une rupture est prévue entre le {start} et le {end} :',
    },
    'en': {
        'STOCK': 'Current stock levels:',
        'RUPTURE': 'Products out of stock, now or expected:',
        'THRESHOLD': 'These products are below their minimum threshold:',
        'COUNT': 'Number of products in the catalogue:',
        'PRODUCTS': 'Products in the catalogue:',
        'CATEGORY': 'Categories:',
        'SUPPLIER': 'Supplier information:',
        'PREDICTION': 'Stock forecasts{period}:',
        'TOP_SALES': 'Best-selling products{period} (delivered sales). Amounts after line discounts; global discounts not allocated:',
        'TOP_SALES_ASC': 'Least-selling products{period} (delivered sales). Amounts after line discounts; global discounts not allocated:',
        'RECOMMANDATION': 'Recommendations:',
        'STOCK_VALUE': 'Stock value (current stock × price):',
        'MOVEMENTS': 'Latest stock movements{period}:',
        'DORMANT': 'Products with no movement for {days} days:',
        'COMPARE': 'Delivered sales comparison:',
        'SALES': 'Sales{period}, by status:',
        'PURCHASES': 'Purchase orders{period}, by status:',
        'ALERTS': 'Unresolved alerts:',
        'REFUNDS': 'Refunds{period}:',
        'SUPPLIER_PERF': 'Lead times and volumes by supplier{period} (visible purchase orders):',
        'SHORTAGE_RISK': 'Products with a stock-out expected between {start} and {end}:',
    },
}
NO_MATCH = {
    'fr': {
        'STOCK': "Je n'ai trouvé aucun produit actif correspondant.", 'RUPTURE': "Aucune rupture de stock, actuelle ou prévue.",
        'THRESHOLD': 'Tous les produits sont au-dessus de leur seuil minimum.', 'PRODUCTS': 'Aucun produit ne correspond à ce filtre.',
        'CATEGORY': 'Aucune catégorie ne correspond.', 'SUPPLIER': 'Aucun fournisseur ne correspond.',
        'PREDICTION': 'Aucune prévision sur cette période pour ce choix.',
        'TOP_SALES': 'Aucune vente livrée sur cette période.', 'RECOMMANDATION': 'Aucune recommandation pour ce produit.',
        'STOCK_VALUE': 'Aucun produit actif ne correspond.', 'MOVEMENTS': 'Aucun mouvement de stock pour ce choix.',
        'DORMANT': 'Tous les produits actifs ont bougé depuis {days} jours.',
        'ALERTS': 'Aucune alerte active.', 'REFUNDS': 'Aucun remboursement pour ce choix.',
        'SHORTAGE_RISK': 'Aucune rupture prévue entre le {start} et le {end}.', 'SALES': 'Aucune vente sur cette période.',
        'PURCHASES': 'Aucun bon de commande pour ce choix.', 'COMPARE': 'Aucune période reconnue à comparer.',
        'SUPPLIER_PERF': 'Aucun fournisseur actif ne correspond.',
    },
    'en': {
        'STOCK': 'No matching active product.', 'RUPTURE': 'No stock-out, current or expected.',
        'THRESHOLD': 'All products are above their minimum threshold.', 'PRODUCTS': 'No product matches this filter.',
        'CATEGORY': 'No matching category.', 'SUPPLIER': 'No matching supplier.',
        'PREDICTION': 'No forecast for this period and selection.', 'TOP_SALES': 'No delivered sale in this period.',
        'RECOMMANDATION': 'No recommendation for this product.', 'STOCK_VALUE': 'No matching active product.',
        'MOVEMENTS': 'No stock movement for this selection.', 'DORMANT': 'Every active product moved in the last {days} days.',
        'ALERTS': 'No active alert.', 'REFUNDS': 'No refund for this selection.',
        'SHORTAGE_RISK': 'No stock-out expected between {start} and {end}.', 'SALES': 'No sale in this period.',
        'PURCHASES': 'No purchase order for this selection.', 'COMPARE': 'No period recognised to compare.',
        'SUPPLIER_PERF': 'No matching active supplier.',
    },
}
NO_DATA = {
    'fr': {
        'PREDICTION': "Aucune prévision n'a encore été calculée. Lancez une prévision depuis la page Prévisions.",
        'SHORTAGE_RISK': "Aucune prévision n'a encore été calculée : je ne peux pas estimer le risque de rupture.",
        'RECOMMANDATION': "Aucune recommandation n'a encore été produite.",
        'TOP_SALES': "Aucune vente livrée n'est enregistrée (ou visible pour votre compte).",
        'SALES': "Aucune vente n'est enregistrée (ou visible pour votre compte).",
        'COMPARE': "Aucune vente n'est enregistrée (ou visible pour votre compte).",
        'PURCHASES': "Aucun bon de commande n'est enregistré (ou visible pour votre compte).",
        'REFUNDS': "Aucun remboursement n'est enregistré (ou visible pour votre compte).",
        'MOVEMENTS': "Aucun mouvement de stock n'est enregistré.", 'PRODUCTS': 'Le catalogue est vide.',
        'CATEGORY': "Aucune catégorie n'est enregistrée.", 'SUPPLIER': "Aucun fournisseur n'est enregistré.",
        'SUPPLIER_PERF': "Aucun fournisseur n'est enregistré.",
    },
    'en': {
        'PREDICTION': 'No forecast has been computed yet. Run one from the Forecasts page.',
        'SHORTAGE_RISK': 'No forecast has been computed yet: I cannot estimate the stock-out risk.',
        'RECOMMANDATION': 'No recommendation has been produced yet.',
        'TOP_SALES': 'No delivered sale is recorded (or visible to your account).',
        'SALES': 'No sale is recorded (or visible to your account).',
        'COMPARE': 'No sale is recorded (or visible to your account).',
        'PURCHASES': 'No purchase order is recorded (or visible to your account).',
        'REFUNDS': 'No refund is recorded (or visible to your account).',
        'MOVEMENTS': 'No stock movement is recorded.', 'PRODUCTS': 'The catalogue is empty.',
        'CATEGORY': 'No category is recorded.', 'SUPPLIER': 'No supplier is recorded.',
        'SUPPLIER_PERF': 'No supplier is recorded.',
    },
}
TEXTS = {
    'fr': {
        'guidance': ('Bonjour ! Je réponds à partir des données de PrediStock : stocks, ruptures, prévisions, ventes, '
                     'achats, alertes, remboursements et fournisseurs. Par exemple :'),
        'not_understood': "Je n'ai pas compris la question. Voici des formulations proches que je sais traiter :",
        'unavailable': 'Les données métier sont temporairement indisponibles.',
        'clarify_product': 'Plusieurs produits correspondent. Lequel voulez-vous dire ?',
        'clarify_supplier': 'Plusieurs fournisseurs correspondent. Lequel voulez-vous dire ?',
        'clarify_category': 'Plusieurs catégories correspondent. Laquelle voulez-vous dire ?',
        'clarify_intent': 'Votre question peut se lire de plusieurs façons. Que voulez-vous savoir ?',
        'more_rows': '… et {n} autre(s) ligne(s).', 'truncated': "_Affichage limité à {n} lignes : d'autres résultats existent._",
        'unpriced': ' {n} produit(s) sans prix ne sont pas comptés.', 'total_value': 'Valeur totale : {total}.',
        'sales_total': 'Ventes livrées {period} : {count} vente(s) pour {amount}.',
        'sales_total_product': 'Livré {period} : {count} unité(s) pour {amount}.',
        'purchases_total': '{count} bon(s) de commande pour {amount}.',
        'refunds_total': '{count} remboursement(s) pour {amount}, dont {unsettled} non réglés.',
        'compare_change': 'Évolution : {change} %.', 'compare_no_base': "Pas d'évolution calculable : aucune vente sur la période de référence.",
        'no_forecast_note': "Aucune prévision n'est calculée : seules les ruptures actuelles sont vérifiées.",
        'verdict_out_now': '{product} est déjà en rupture (stock actuel : {stock}).',
        'verdict_rupture_expected': 'Oui : une rupture de {product} est prévue le {date} (stock prévu minimum : {low}).',
        'verdict_enough': "Non : d'après les prévisions, le stock de {product} reste positif jusqu'au {end} (minimum prévu : {low}).",
        'verdict_no_forecast': ("Je ne peux pas le dire : aucune prévision n'est calculée pour {product} sur cette période. "
                                'Stock actuel : {stock}.'),
    },
    'en': {
        'guidance': ('Hello! I answer from PrediStock data: stock, stock-outs, forecasts, sales, purchases, alerts, '
                     'refunds and suppliers. For example:'),
        'not_understood': "I didn't understand the question. Here are close questions I can answer:",
        'unavailable': 'Business data is temporarily unavailable.',
        'clarify_product': 'Several products match. Which one do you mean?',
        'clarify_supplier': 'Several suppliers match. Which one do you mean?',
        'clarify_category': 'Several categories match. Which one do you mean?',
        'clarify_intent': 'Your question can be read in several ways. What would you like to know?',
        'more_rows': '… and {n} more row(s).', 'truncated': '_Display limited to {n} rows: more results exist._',
        'unpriced': ' {n} product(s) without a price are not counted.', 'total_value': 'Total value: {total}.',
        'sales_total': 'Delivered sales {period}: {count} sale(s) for {amount}.',
        'sales_total_product': 'Delivered {period}: {count} unit(s) for {amount}.',
        'purchases_total': '{count} purchase order(s) for {amount}.',
        'refunds_total': '{count} refund(s) for {amount}, of which {unsettled} unsettled.',
        'compare_change': 'Change: {change} %.', 'compare_no_base': 'No change can be computed: no sale in the reference period.',
        'no_forecast_note': 'No forecast is computed: only current stock-outs are checked.',
        'verdict_out_now': '{product} is already out of stock (current stock: {stock}).',
        'verdict_rupture_expected': 'Yes: {product} is expected to run out on {date} (lowest forecast stock: {low}).',
        'verdict_enough': 'No: according to the forecasts, {product} stays in stock until {end} (lowest forecast: {low}).',
        'verdict_no_forecast': "I can't tell: no forecast is computed for {product} over this period. Current stock: {stock}.",
    },
}

# Questions types, comprises par le moteur (vérifié par les tests) : suggestions, précisions et aide.
EXAMPLES = {
    'STOCK': (('Niveaux de stock', 'Stock levels'), ('Stock de {product}', 'Stock of {product}')),
    'RUPTURE': (('Produits en rupture', 'Out of stock products'), None),
    'THRESHOLD': (('Produits sous le seuil', 'Products below threshold'), None),
    'COUNT': (('Combien de produits ?', 'How many products?'), None),
    'PRODUCTS': (('Liste des produits', 'Show all products'), None),
    'CATEGORY': (('Liste des catégories', 'Product categories'), ('Catégorie de {product}', 'Category of {product}')),
    'SUPPLIER': (('Liste des fournisseurs', 'Supplier list'), ('Fournisseur de {product}', 'Supplier of {product}')),
    'PREDICTION': (('Prévisions de la semaine prochaine', 'Forecasts for next week'),
                   ('Prévision pour {product}', 'Forecast for {product}')),
    'TOP_SALES': (('Top 5 des ventes du mois', 'Top 5 best sellers this month'), None),
    'RECOMMANDATION': (('Recommandations en cours', 'Current recommendations'),
                       ('Recommandations pour {product}', 'Recommendations for {product}')),
    'STOCK_VALUE': (('Valeur du stock', 'Stock value'), ('Valeur du stock de {product}', 'Stock value of {product}')),
    'MOVEMENTS': (('Mouvements de stock récents', 'Recent stock movements'),
                  ('Derniers mouvements de {product}', 'Recent movements for {product}')),
    'DORMANT': (('Produits sans mouvement depuis 30 jours', 'Products not moved in 30 days'), None),
    'COMPARE': (('Compare les ventes de ce mois et du mois dernier', 'Compare sales this month vs last month'),
                ('Compare les ventes de {product} ce mois-ci et le mois dernier', 'Compare sales of {product} this month vs last month')),
    'SALES': (("Chiffre d'affaires du mois", 'Revenue this month'), ('Ventes de {product} ce mois-ci', 'Sales of {product} this month')),
    'PURCHASES': (('Achats du mois', 'Purchases this month'), None),
    'ALERTS': (('Alertes actives', 'Active alerts'), ('Alertes actives sur {product}', 'Active alerts for {product}')),
    'REFUNDS': (('Remboursements non réglés', 'Unsettled refunds'), ('Retours sur {product}', 'Refunds for {product}')),
    'SUPPLIER_PERF': (('Délais des fournisseurs', 'Supplier lead times'), None),
    'SHORTAGE_RISK': (('Produits qui risquent de manquer la semaine prochaine', 'Products at risk of running out next week'),
                      ('Vais-je manquer de {product} ?', 'Will we run out of {product}?')),
}
FOLLOW_UPS = {
    'STOCK': ('PREDICTION', 'SHORTAGE_RISK', 'MOVEMENTS'), 'RUPTURE': ('RECOMMANDATION', 'THRESHOLD', 'SHORTAGE_RISK'),
    'THRESHOLD': ('RUPTURE', 'RECOMMANDATION', 'SHORTAGE_RISK'), 'COUNT': ('PRODUCTS', 'CATEGORY', 'STOCK_VALUE'),
    'PRODUCTS': ('STOCK_VALUE', 'THRESHOLD', 'CATEGORY'), 'CATEGORY': ('STOCK_VALUE', 'PRODUCTS', 'TOP_SALES'),
    'SUPPLIER': ('SUPPLIER_PERF', 'PURCHASES', 'STOCK'), 'PREDICTION': ('SHORTAGE_RISK', 'RECOMMANDATION', 'STOCK'),
    'TOP_SALES': ('SALES', 'COMPARE', 'DORMANT'), 'RECOMMANDATION': ('SHORTAGE_RISK', 'PURCHASES', 'THRESHOLD'),
    'STOCK_VALUE': ('DORMANT', 'TOP_SALES', 'THRESHOLD'), 'MOVEMENTS': ('STOCK', 'DORMANT', 'SALES'),
    'DORMANT': ('STOCK_VALUE', 'TOP_SALES', 'MOVEMENTS'), 'COMPARE': ('TOP_SALES', 'SALES', 'PURCHASES'),
    'SALES': ('COMPARE', 'TOP_SALES', 'REFUNDS'), 'PURCHASES': ('SUPPLIER_PERF', 'RECOMMANDATION', 'SALES'),
    'ALERTS': ('RUPTURE', 'THRESHOLD', 'SHORTAGE_RISK'), 'REFUNDS': ('SALES', 'PURCHASES', 'MOVEMENTS'),
    'SUPPLIER_PERF': ('PURCHASES', 'SUPPLIER', 'RECOMMANDATION'), 'SHORTAGE_RISK': ('PREDICTION', 'RECOMMANDATION', 'STOCK'),
}
STARTERS = ('STOCK', 'RUPTURE', 'SALES')


def _lang(language):
    return 'en' if language == 'en' else 'fr'


def example(intent, language, product=None):
    """Question type pour une intention, avec le produit quand elle en accepte un."""
    generic, specific = EXAMPLES[intent]
    index = 1 if _lang(language) == 'en' else 0
    if product and specific:
        return specific[index].format(product=product)
    return generic[index]


def suggestions(intents, language, product=None):
    return [{'label': text, 'message': text} for text in (example(intent, language, product) for intent in intents)]


def period_label(code, language):
    if not code:
        return ''
    words = PERIODS[_lang(language)]
    if code in words:
        return words[code]
    m = re.fullmatch(r'(last|next)_(\d+)_days', code)
    if m:
        return words[f'{m.group(1)}_days'].format(n=m.group(2))
    m = re.fullmatch(r'month:(\d{1,2})', code)
    if m:
        return words['month'].format(month=MONTH_NAMES[_lang(language)][int(m.group(1)) - 1])
    return code


def number(value, language):
    if isinstance(value, Decimal) and value == value.to_integral_value():
        value = int(value)
    if isinstance(value, int):
        text = f'{value:,}'
    elif isinstance(value, (float, Decimal)):
        text = f'{value:,.2f}'
    else:
        return str(value)
    if _lang(language) == 'fr':
        return text.replace(',', '\u202f').replace('.', ',')
    return text


def money(value, language):
    return f"{number(Decimal(value or 0).quantize(Decimal(1)), language)} Ar"


def day(value, language='fr'):
    """25/12/2026 en français ; 2026-12-25 en anglais (sans ambiguïté jour/mois)."""
    if isinstance(value, datetime):
        value = timezone.localtime(value) if timezone.is_aware(value) else value
    return value.strftime('%Y-%m-%d' if _lang(language) == 'en' else '%d/%m/%Y')


def cell(column, value, language):
    """Valeur affichable d'une case : traduite, datée ou formatée."""
    if value is None:
        return '—'
    if column == 'period':
        return period_label(value, language)
    if column in TRANSLATED_COLUMNS and isinstance(value, str):
        return VALUES[_lang(language)].get(value, value)
    if isinstance(value, (date, datetime)):
        return day(value, language)
    if column in MONEY_COLUMNS:
        return money(value, language)
    if isinstance(value, (int, float, Decimal)):
        return number(value, language)
    return str(value)


def translate_rows(columns, rows, language):
    """Lignes renvoyées au client : seules les valeurs codées (statuts, périodes) sont traduites."""
    targets = [index for index, column in enumerate(columns) if column in TRANSLATED_COLUMNS]
    if not targets:
        return rows
    return [tuple(cell(columns[i], value, language) if i in targets else value for i, value in enumerate(row))
            for row in rows]


def column_labels(columns, language):
    return [LABELS[_lang(language)].get(column, column) for column in columns]


def _intro(u, result, language):
    lang = _lang(language)
    key = 'TOP_SALES_ASC' if u.intent == 'TOP_SALES' and u.entities.get('order') == 'asc' else u.intent
    period = period_label(result.summary.get('period'), lang)
    return INTRO[lang][key].format(
        period=f' {period}' if period else '', days=result.summary.get('days', ''),
        start=_maybe_day(result.summary.get('start'), lang), end=_maybe_day(result.summary.get('end'), lang))


def _maybe_day(value, language='fr'):
    return day(value, language) if value else ''


def _summary(u, result, language):
    """Phrase chiffrée placée avant le tableau, ou réponse complète pour une question fermée."""
    lang, s, texts = _lang(language), result.summary, TEXTS[_lang(language)]
    if u.intent == 'STOCK_VALUE':
        text = texts['total_value'].format(total=money(s['total'], lang))
        return text + (texts['unpriced'].format(n=s['unpriced']) if s.get('unpriced') else '')
    if u.intent == 'SALES':
        key = 'sales_total_product' if s.get('by_product') else 'sales_total'
        return texts[key].format(period=period_label(s.get('period'), lang), count=number(s['count'], lang),
                                 amount=money(s['amount'], lang))
    if u.intent == 'PURCHASES' and result.rows:
        return texts['purchases_total'].format(count=number(s['count'], lang), amount=money(s['amount'], lang))
    if u.intent == 'REFUNDS' and result.rows:
        return texts['refunds_total'].format(count=number(s['count'], lang), amount=money(s['amount'], lang),
                                             unsettled=money(s['unsettled'], lang))
    if u.intent == 'COMPARE' and len(result.rows) == 2:
        if 'change' not in s:
            return texts['compare_no_base']
        sign = '+' if s['change'] > 0 else ''
        return texts['compare_change'].format(change=sign + number(round(float(s['change']), 1), lang))
    if u.intent == 'RUPTURE' and not s.get('forecast_available', True):
        return texts['no_forecast_note']
    return ''


def _verdict(result, language):
    """« Vais-je manquer de X ? » : une phrase oui / non / je ne sais pas."""
    lang = _lang(language)
    name, current, low, first, verdict = result.rows[0]
    return TEXTS[lang][f'verdict_{verdict}'].format(
        product=name, stock=number(current, lang), low=number(low, lang) if low is not None else '—',
        date=_maybe_day(first, lang), end=_maybe_day(result.summary.get('end'), lang))


def _empty(u, result, language):
    lang = _lang(language)
    table = NO_DATA[lang] if result.empty_reason == 'no_data' and u.intent in NO_DATA[lang] else NO_MATCH[lang]
    text = table.get(u.intent, 'Aucun résultat.' if lang == 'fr' else 'No result.')
    return text.format(days=result.summary.get('days', ''), start=_maybe_day(result.summary.get('start'), lang),
                       end=_maybe_day(result.summary.get('end'), lang))


def facts(u, result, language):
    """Texte complet d'une réponse factuelle."""
    if not result.rows:
        return _empty(u, result, language)
    lang = _lang(language)
    if u.intent == 'SHORTAGE_RISK' and 'verdict' in result.summary:
        return _verdict(result, lang)
    labels = column_labels(result.columns, lang)
    lines = [_intro(u, result, lang)]
    summary = _summary(u, result, lang)
    if summary:
        lines.insert(0 if u.intent in ('SALES', 'STOCK_VALUE') else 1, summary)
    lines.append('')
    for row in result.rows[:SHOWN_IN_TEXT]:
        lines.append('• ' + '  |  '.join(f'**{label}** : {cell(column, value, lang)}'
                                         for label, column, value in zip(labels, result.columns, row)))
    hidden = len(result.rows) - SHOWN_IN_TEXT
    if hidden > 0:
        lines.append(TEXTS[lang]['more_rows'].format(n=hidden))
    if result.truncated:
        lines.append(TEXTS[lang]['truncated'].format(n=len(result.rows)))
    return '\n'.join(lines)
