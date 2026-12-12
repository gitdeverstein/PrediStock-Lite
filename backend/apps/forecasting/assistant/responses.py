"""Textes des réponses (fr/en), construits uniquement à partir des lignes et totaux lus en base."""
import re
from datetime import date, datetime
from decimal import Decimal

from django.utils import timezone

SHOWN_IN_TEXT = 5
MONEY_COLUMNS = {'price', 'value', 'amount', 'line_amount', 'previous_amount', 'change'}
TRANSLATED_COLUMNS = {'status', 'verdict', 'movement_type', 'priority', 'refund_type', 'settlement', 'period'}

LABELS = {
    'fr': {
        'product': 'Produit', 'stock': 'Stock actuel', 'threshold': 'Seuil minimum', 'status': 'Statut', 'gap': 'Écart',
        'count': 'Nombre total de produits actifs', 'previous_amount': 'Période précédente (Ar)', 'change': 'Écart (Ar)',
        'category': 'Catégorie', 'price': 'Prix (Ar)',
        'product_count': 'Nombre de produits', 'total_stock': 'Stock total', 'supplier': 'Fournisseur',
        'lead_time': 'Délai annoncé (jours)', 'products_supplied': 'Produits fournis', 'date': 'Date',
        'forecast_stock': 'Stock prévu', 'quantity_sold': 'Quantité vendue', 'line_amount': 'Montant des lignes (Ar)',
        'type': 'Type', 'suggested_qty': 'Quantité suggérée', 'priority': 'Priorité', 'value': 'Valeur (Ar)',
        'movement_type': 'Mouvement', 'quantity': 'Quantité', 'reason': 'Motif', 'last_movement': 'Dernier mouvement',
        'period': 'Période', 'sales_count': 'Nombre de ventes', 'amount': 'Montant (Ar)', 'orders': 'Bons de commande',
        'refund_type': 'Origine', 'settlement': 'Règlement', 'measured_delay': 'Délai constaté (jours)',
        'threshold_date': 'Sous le seuil le', 'rupture_date': 'Rupture prévue le', 'lowest_forecast': 'Stock prévu minimum', 'verdict': 'Verdict',
        'created': 'Créée le', 'alert_type': 'Alerte',
    },
    'en': {
        'product': 'Product', 'stock': 'Current stock', 'threshold': 'Minimum threshold', 'status': 'Status', 'gap': 'Gap',
        'count': 'Active products', 'previous_amount': 'Previous period (Ar)', 'change': 'Change (Ar)',
        'category': 'Category', 'price': 'Price (Ar)', 'product_count': 'Products',
        'total_stock': 'Total stock', 'supplier': 'Supplier', 'lead_time': 'Stated lead time (days)',
        'products_supplied': 'Products supplied', 'date': 'Date', 'forecast_stock': 'Forecast stock',
        'quantity_sold': 'Quantity sold', 'line_amount': 'Line amount (Ar)', 'type': 'Type',
        'suggested_qty': 'Suggested quantity', 'priority': 'Priority', 'value': 'Value (Ar)',
        'movement_type': 'Movement', 'quantity': 'Quantity', 'reason': 'Reason', 'last_movement': 'Last movement',
        'period': 'Period', 'sales_count': 'Sales', 'amount': 'Amount (Ar)', 'orders': 'Purchase orders',
        'refund_type': 'Source', 'settlement': 'Settlement', 'measured_delay': 'Measured delay (days)',
        'threshold_date': 'Below threshold on', 'rupture_date': 'Stock-out expected on', 'lowest_forecast': 'Lowest forecast stock', 'verdict': 'Verdict',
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
           'last_month': 'le mois dernier', 'this_year': 'cette année', 'all_time': 'depuis le début', 'since_monday': 'depuis lundi',
           'last_days': 'sur les {n} derniers jours', 'next_days': 'dans les {n} prochains jours', 'month': 'en {month}'},
    'en': {'today': 'today', 'yesterday': 'yesterday', 'tomorrow': 'tomorrow', 'this_week': 'this week',
           'last_week': 'last week', 'next_week': 'next week', 'this_month': 'this month', 'last_month': 'last month',
           'this_year': 'this year', 'all_time': 'since the beginning', 'since_monday': 'since Monday', 'last_days': 'over the last {n} days',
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
        'TOP_SALES': 'Aucune vente livrée{period}.', 'RECOMMANDATION': 'Aucune recommandation en attente.',
        'STOCK_VALUE': 'Aucun produit actif ne correspond.', 'MOVEMENTS': 'Aucun mouvement de stock pour ce choix.',
        'DORMANT': 'Tous les produits actifs ont bougé depuis {days} jours.',
        'ALERTS': 'Aucune alerte active.', 'REFUNDS': 'Aucun remboursement pour ce choix.',
        'SHORTAGE_RISK': 'Aucune rupture prévue entre le {start} et le {end}.', 'SALES': 'Aucune vente{period}.',
        'PURCHASES': 'Aucun bon de commande pour ce choix.', 'COMPARE': 'Aucune période reconnue à comparer.',
        'SUPPLIER_PERF': 'Aucun fournisseur actif ne correspond.',
    },
    'en': {
        'STOCK': 'No matching active product.', 'RUPTURE': 'No stock-out, current or expected.',
        'THRESHOLD': 'All products are above their minimum threshold.', 'PRODUCTS': 'No product matches this filter.',
        'CATEGORY': 'No matching category.', 'SUPPLIER': 'No matching supplier.',
        'PREDICTION': 'No forecast for this period and selection.', 'TOP_SALES': 'No delivered sale{period}.',
        'RECOMMANDATION': 'No pending recommendation.', 'STOCK_VALUE': 'No matching active product.',
        'MOVEMENTS': 'No stock movement for this selection.', 'DORMANT': 'Every active product moved in the last {days} days.',
        'ALERTS': 'No active alert.', 'REFUNDS': 'No refund for this selection.',
        'SHORTAGE_RISK': 'No stock-out expected between {start} and {end}.', 'SALES': 'No sale{period}.',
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
        'clarify_product': '{n} produits correspondent. Lequel voulez-vous dire ?',
        'clarify_supplier': '{n} fournisseurs correspondent. Lequel voulez-vous dire ?',
        'clarify_category': '{n} catégories correspondent. Laquelle voulez-vous dire ?',
        'clarify_other': ' Sinon, écrivez le nom complet.',
        'clarify_intent': 'Votre question peut se lire de plusieurs façons. Que voulez-vous savoir ?',
        'action': 'Je peux consulter les données, pas les modifier. La modification se fait depuis la page concernée.',
        'year': "Je ne sais pas encore filtrer sur l'année {detail}. Je peux répondre sur cette année ou sur une période récente.",
        'unknown_name': 'Je ne trouve aucun produit, fournisseur ou catégorie nommé « {detail} ».',
        'which_product': 'De quel produit parlez-vous ? Donnez-moi son nom.',
        'scope_category': 'la catégorie {name}', 'scope_supplier': 'le fournisseur {name}',
        'scope_sales': 'Pour {scope} uniquement : montants des lignes, après remises de ligne (remises globales non réparties).',
        'scope_purchases': 'Pour {scope} uniquement : montants des lignes de commande.',
        'explain_sales': 'Je ne connais pas les causes. Voici les produits qui pèsent le plus dans {trend} des ventes livrées, du {start} au {end} contre du {before_start} au {before_end} (montants des lignes, hors remises globales) :',
        'explain_up': 'la hausse', 'explain_down': 'la baisse', 'explain_flat': 'les variations',
        'explain_product': 'Je ne connais pas les causes, voici les chiffres. {name} : en stock {stock}, seuil minimum {threshold} ; sorties des {days} derniers jours : {out}.',
        'explain_low': ' Prévision : minimum {low}.', 'explain_rupture': ' Prévision : rupture le {date}.',
        'thanks': 'Avec plaisir. Une autre question ?',
        'why': 'Je montre les données enregistrées, je n’en explique pas les causes. Demandez « pourquoi ? » après une comparaison des ventes ou une question sur un produit : je montrerai les chiffres derrière la réponse.',
        'profit': 'Je ne calcule ni bénéfice ni marge. Je peux donner le chiffre d’affaires et la valeur du stock.',
        'out_of_scope': 'Cela sort de ce que je sais faire : je réponds sur les données de PrediStock.',
        'more_rows': '… et {n} autre(s) ligne(s).', 'truncated': "_Affichage limité à {n} lignes : d'autres résultats existent._",
        'unpriced': (' {n} produit sans prix n’est pas compté.', ' {n} produits sans prix ne sont pas comptés.'),
        'total_value': 'Valeur du stock : {total} (stock actuel × prix).',
        'sales_total': 'Ventes livrées {period} : {count} pour {amount}.', 'sale': ('vente', 'ventes'),
        'sales_total_product': '{product}, livré {period} : {count} pour {amount}.', 'as_of': '(au {date})',
        'order': ('bon de commande', 'bons de commande'), 'purchases_total': '{count}{period} pour {amount}.',
        'refund': ('remboursement', 'remboursements'), 'refunds_total': '{count}{period} pour {amount}, dont {unsettled} non réglés.',
        'refunds_unsettled': '{count}{period} non réglés pour {amount}.',
        'compare_up': 'les ventes sont en hausse de {diff} ({change}\u00a0%)', 'compare_down': 'les ventes sont en baisse de {diff} ({change}\u00a0%)',
        'compare_flat': 'les ventes sont stables', 'compare_side': '{amount} ({count}) du {start} au {end}',
        'compare': '{trend} : {current}, contre {previous}.', 'yes': 'Oui : ', 'no': 'Non : ',
        'compare_no_base': "Pas d'évolution calculable : aucune vente du {start} au {end}. Sur la période demandée : {current}.",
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
        'clarify_product': '{n} products match. Which one do you mean?',
        'clarify_supplier': '{n} suppliers match. Which one do you mean?',
        'clarify_category': '{n} categories match. Which one do you mean?',
        'clarify_other': ' Otherwise, type the full name.',
        'clarify_intent': 'Your question can be read in several ways. What would you like to know?',
        'action': 'I can read the data but not change it. Make the change from the relevant page.',
        'year': "I can't filter on {detail} yet. I can answer for this year or a recent period.",
        'unknown_name': 'I can\'t find any product, supplier or category named "{detail}". Names are those of your catalogue.',
        'which_product': 'Which product do you mean? Give me its name.',
        'scope_category': 'category {name}', 'scope_supplier': 'supplier {name}',
        'scope_sales': 'For {scope} only: line amounts after line discounts (global discounts not allocated).',
        'scope_purchases': 'For {scope} only: order line amounts.',
        'explain_sales': "I don't know the causes. These products weigh most in the {trend} of delivered sales, {start} to {end} against {before_start} to {before_end} (line amounts, global discounts excluded):",
        'explain_up': 'rise', 'explain_down': 'drop', 'explain_flat': 'changes',
        'explain_product': "I don't know the causes, here are the figures. {name}: {stock} in stock, minimum threshold {threshold}; issued in the last {days} days: {out}.",
        'explain_low': ' Forecast: lowest {low}.', 'explain_rupture': ' Forecast: stock-out on {date}.',
        'thanks': "You're welcome. Another question?",
        'why': 'I show the recorded data; I do not explain the causes. Ask "why?" after a sales comparison or a question about a product and I will show the figures behind it.',
        'profit': 'I do not compute profit or margin. I can give revenue and stock value.',
        'out_of_scope': 'That is outside what I can do: I answer about PrediStock data.',
        'more_rows': '… and {n} more row(s).', 'truncated': '_Display limited to {n} rows: more results exist._',
        'unpriced': (' {n} product without a price is not counted.', ' {n} products without a price are not counted.'),
        'total_value': 'Stock value: {total} (current stock × price).',
        'sales_total': 'Delivered sales {period}: {count} for {amount}.', 'sale': ('sale', 'sales'),
        'sales_total_product': '{product}, delivered {period}: {count} for {amount}.', 'as_of': '(as of {date})',
        'order': ('purchase order', 'purchase orders'), 'purchases_total': '{count}{period} for {amount}.',
        'refund': ('refund', 'refunds'), 'refunds_total': '{count}{period} for {amount}, of which {unsettled} unsettled.',
        'refunds_unsettled': 'Unsettled: {count}{period} for {amount}.',
        'compare_up': 'sales are up by {diff} ({change} %)', 'compare_down': 'sales are down by {diff} ({change} %)',
        'compare_flat': 'sales are unchanged', 'compare_side': '{amount} ({count}) from {start} to {end}',
        'compare': '{trend}: {current}, against {previous}.', 'yes': 'Yes: ', 'no': 'No: ',
        'compare_no_base': 'No change can be computed: no sale from {start} to {end}. Over the requested period: {current}.',
        'no_forecast_note': 'No forecast is computed: only current stock-outs are checked.',
        'verdict_out_now': '{product} is already out of stock (current stock: {stock}).',
        'verdict_rupture_expected': 'Yes: {product} is expected to run out on {date} (lowest forecast stock: {low}).',
        'verdict_enough': 'No: according to the forecasts, {product} stays in stock until {end} (lowest forecast: {low}).',
        'verdict_no_forecast': "I can't tell: no forecast is computed for {product} over this period. Current stock: {stock}.",
    },
}

# Première ligne d'une liste : son total réel, pas seulement les lignes affichées. (singulier, pluriel)
HEADS = {
    'fr': {
        'STOCK': ('{total} produit : {out} en rupture, {low} sous le seuil.',
                  '{total} produits : {out} en rupture, {low} sous le seuil. Les stocks les plus bas d’abord.'),
        'THRESHOLD': ('{total} produit est sous son seuil minimum.', '{total} produits sont sous leur seuil minimum.'),
        'PRODUCTS': ('{total} produit actif{category}.', '{total} produits actifs{category}.'),
        'DORMANT': ('{total} produit sans aucun mouvement depuis {days} jours.',
                    '{total} produits sans aucun mouvement depuis {days} jours.'),
        'MOVEMENTS': ('{total} mouvement de stock{period}.', '{total} mouvements de stock{period}, les plus récents d’abord.'),
        'PREDICTION': ('{total} produit avec une prévision{period}, dont {risk} en rupture prévue.',
                       '{total} produits avec une prévision{period}, dont {risk} en rupture prévue.'),
        'RECOMMANDATION': ('{total} recommandation en attente, dont {high} de priorité haute.',
                           '{total} recommandations en attente, dont {high} de priorité haute.'),
        'ALERTS': ('{total} alerte non résolue.', '{total} alertes non résolues, les plus urgentes d’abord.'),
        'SHORTAGE_RISK': ('{total} produit risque de manquer entre le {start} et le {end}.',
                          '{total} produits risquent de manquer entre le {start} et le {end}.'),
        'out': ('{out} produit en rupture de stock', '{out} produits en rupture de stock'),
        'soon': ('{soon} autre avec une rupture prévue', '{soon} autres avec une rupture prévue'),
        'soon_only': ('{soon} produit avec une rupture prévue', '{soon} produits avec une rupture prévue'),
        'category': ' dans la catégorie {category}',
    },
    'en': {
        'STOCK': ('{total} product: {out} out of stock, {low} below threshold.',
                  '{total} products: {out} out of stock, {low} below threshold. Lowest stock first.'),
        'THRESHOLD': ('{total} product is below its minimum threshold.', '{total} products are below their minimum threshold.'),
        'PRODUCTS': ('{total} active product{category}.', '{total} active products{category}.'),
        'DORMANT': ('{total} product with no movement for {days} days.', '{total} products with no movement for {days} days.'),
        'MOVEMENTS': ('{total} stock movement{period}.', '{total} stock movements{period}, latest first.'),
        'PREDICTION': ('{total} product with a forecast{period}, {risk} expected to run out.',
                       '{total} products with a forecast{period}, {risk} expected to run out.'),
        'RECOMMANDATION': ('{total} pending recommendation, {high} high priority.',
                           '{total} pending recommendations, {high} high priority.'),
        'ALERTS': ('{total} unresolved alert.', '{total} unresolved alerts, most urgent first.'),
        'SHORTAGE_RISK': ('{total} product is at risk of running out between {start} and {end}.',
                          '{total} products are at risk of running out between {start} and {end}.'),
        'out': ('{out} product out of stock', '{out} products out of stock'),
        'soon': ('{soon} more expected to run out', '{soon} more expected to run out'),
        'soon_only': ('{soon} product expected to run out', '{soon} products expected to run out'),
        'category': ' in the {category} category',
    },
}

# Réponses en une phrase, quand la demande porte sur une seule chose.
ONE = {
    'fr': {
        'stock_ok': '{product} : {stock} en stock (seuil minimum : {threshold}).',
        'stock_low': '{product} : {stock} en stock, sous le seuil minimum de {threshold}.',
        'stock_out': '{product} : en rupture de stock (seuil minimum : {threshold}).',
        'price': '{product} : {price} par {unit}.', 'no_price': "{product} n'a pas de prix renseigné.",
        'value': '{product} : {value} en stock ({stock} × {price}).',
        'rupture_out': 'Oui : {product} est en rupture de stock.',
        'rupture_soon': 'Pas encore : {product} a {stock} en stock, rupture prévue le {date}.',
        'rupture_no': 'Non : {product} n’est pas en rupture ({stock} en stock).',
        'under': 'Oui : {product} est sous son seuil ({stock} pour un minimum de {threshold}).',
        'above': 'Non : {product} est au-dessus de son seuil ({stock}, minimum {threshold}).',
        'supplier': '{product} vient de {supplier} (délai annoncé : {days} jours).',
        'supplier_nodelay': '{product} vient de {supplier}.',
        'no_supplier': "Aucun fournisseur n'est enregistré pour {product}.",
        'category': '{product} est dans la catégorie {category}.', 'no_category': "{product} n'a pas de catégorie.",
        'count': ('{n} produit actif au catalogue.', '{n} produits actifs au catalogue.'),
    },
    'en': {
        'stock_ok': '{product}: {stock} in stock (minimum threshold: {threshold}).',
        'stock_low': '{product}: {stock} in stock, below the minimum threshold of {threshold}.',
        'stock_out': '{product}: out of stock (minimum threshold: {threshold}).',
        'price': '{product}: {price} per {unit}.', 'no_price': '{product} has no price recorded.',
        'value': '{product}: {value} in stock ({stock} × {price}).',
        'rupture_out': 'Yes: {product} is out of stock.',
        'rupture_soon': 'Not yet: {product} has {stock} in stock and is expected to run out on {date}.',
        'rupture_no': 'No: {product} is not out of stock ({stock} in stock).',
        'under': 'Yes: {product} is below its threshold ({stock} for a minimum of {threshold}).',
        'above': 'No: {product} is above its threshold ({stock}, minimum {threshold}).',
        'supplier': '{product} comes from {supplier} (stated lead time: {days} days).',
        'supplier_nodelay': '{product} comes from {supplier}.',
        'no_supplier': 'No supplier is recorded for {product}.',
        'category': '{product} is in the {category} category.', 'no_category': '{product} has no category.',
        'count': ('{n} active product in the catalogue.', '{n} active products in the catalogue.'),
    },
}
_PRICE = re.compile(r'\bprix\b|\bprice\b|\bcoutent?\b|\bcosts?\b')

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


def plural(value, language):
    """Indice du pluriel : « 0 produit » en français, « 0 products » en anglais."""
    return int(value >= 2 if _lang(language) == 'fr' else value != 1)


def quantity(value, unit, language):
    """Quantité avec l'unité du produit : « 19,75 Kg », « 2 pièces »."""
    text = number(value, language)
    if unit == 'pièce':
        words = ('pièce', 'pièces') if _lang(language) == 'fr' else ('unit', 'units')
        unit = words[plural(value, language)]
    return f'{text} {unit}' if unit else text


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
    period = period_label(result.summary.get('period') or ('all_time' if u.intent == 'TOP_SALES' else None), lang)
    return INTRO[lang][key].format(
        period=f' {period}' if period else '', days=result.summary.get('days', ''),
        start=_maybe_day(result.summary.get('start'), lang), end=_maybe_day(result.summary.get('end'), lang))


def _maybe_day(value, language='fr'):
    return day(value, language) if value else ''


def counted(n, key, language):
    """« 1 vente », « 44 ventes »."""
    return f'{number(n, language)} {TEXTS[_lang(language)][key][plural(n, language)]}'


def _spaced(code, language):
    label = period_label(code, language)
    return f' {label}' if label else ''


def _sales_sentence(u, result, language):
    lang, s, texts = _lang(language), result.summary, TEXTS[_lang(language)]
    period = period_label(s.get('period'), lang)
    if s.get('period') in ('this_week', 'this_month', 'this_year'):
        period = f"{period} {texts['as_of'].format(date=day(s['today'], lang))}"
    item = s.get('item')
    if item:
        count = quantity(s['count'], item['unite_mesure'], lang)
        head = texts['sales_total_product'].format(product=item['name'], period=period, count=count,
                                                   amount=money(s['amount'], lang))
    else:
        head = texts['sales_total'].format(period=period, count=counted(s['count'], 'sale', lang),
                                           amount=money(s['amount'], lang))
    others = []
    for status, n, amount in result.rows:
        if status != 'Livré':
            count = quantity(n, item['unite_mesure'], lang) if item else counted(n, 'sale', lang)
            others.append(f"{cell('status', status, lang)}{' ' if lang == 'fr' else ''}: {count} ({money(amount, lang)})")
    return f"{head} {(' ; ' if lang == 'fr' else '; ').join(others)}." if others else head


def _purchases_sentence(result, language):
    lang, s = _lang(language), result.summary
    head = TEXTS[lang]['purchases_total'].format(count=counted(s['count'], 'order', lang), amount=money(s['amount'], lang),
                                                 period=_spaced(s.get('period'), lang))
    detail = [f"{cell('status', status, lang)}{' ' if lang == 'fr' else ''}: {number(n, lang)} ({money(amount, lang)})"
              for status, n, amount in result.rows]
    if len(result.rows) == 1:   # un seul statut : son nombre et son montant sont déjà dans la première phrase
        return f"{head} {cell('status', result.rows[0][0], lang)}."
    return f"{head} {(' ; ' if lang == 'fr' else '; ').join(detail)}."


def _comparison_sentence(u, result, language):
    lang, s, texts = _lang(language), result.summary, TEXTS[_lang(language)]
    item = s.get('item')
    sides = []
    for (_, count, amount), (start, end) in zip(result.rows, s['ranges']):
        count = quantity(count, item['unite_mesure'], lang) if item else counted(count, 'sale', lang)
        sides.append(texts['compare_side'].format(amount=money(amount, lang), count=count, start=day(start, lang),
                                                  end=day(end, lang)))
    prefix = f"{item['name']} : " if item and lang == 'fr' else f"{item['name']}: " if item else ''
    if 'change' not in s:
        start, end = s['ranges'][1]
        text = texts['compare_no_base'].format(start=day(start, lang), end=day(end, lang), current=sides[0])
        return prefix + (text[0].lower() + text[1:] if prefix else text)
    # Écart des montants tels qu'affichés (à l'ariary) : les trois chiffres de la phrase se recoupent.
    diff = Decimal(result.rows[0][2]).quantize(Decimal(1)) - Decimal(result.rows[1][2]).quantize(Decimal(1))
    key = 'compare_up' if diff > 0 else 'compare_down' if diff < 0 else 'compare_flat'
    sign = '+' if diff > 0 else '-'
    change = sign + _one_decimal(abs(s['change']), lang)
    trend = texts[key].format(diff=money(abs(diff), lang), change=change)
    asked_up, asked_down = _ASKED_UP.search(u.text), _ASKED_DOWN.search(u.text)
    if asked_up or asked_down:
        trend = texts['yes' if (diff > 0 if asked_up else diff < 0) else 'no'] + trend
    elif not prefix:
        trend = trend[0].upper() + trend[1:]
    return prefix + texts['compare'].format(trend=trend, current=sides[0], previous=sides[1])


def _one_decimal(value, language):
    text = f'{float(value):,.1f}'
    return text.replace(',', '\u202f').replace('.', ',') if _lang(language) == 'fr' else text


def _summary(u, result, language):
    """Phrase chiffrée placée avant le tableau."""
    lang, s, texts = _lang(language), result.summary, TEXTS[_lang(language)]
    if u.intent == 'STOCK_VALUE':
        text = texts['total_value'].format(total=money(s['total'], lang))
        unpriced = s.get('unpriced')
        return text + (texts['unpriced'][plural(unpriced, lang)].format(n=unpriced) if unpriced else '')
    if u.intent == 'REFUNDS' and result.rows:
        key = 'refunds_unsettled' if u.entities.get('state') == 'unsettled' else 'refunds_total'
        return texts[key].format(count=counted(s['count'], 'refund', lang), amount=money(s['amount'], lang),
                                 unsettled=money(s['unsettled'], lang), period=_spaced(s.get('period'), lang))
    if u.intent == 'RUPTURE' and not s.get('forecast_available', True):
        return texts['no_forecast_note']
    return ''


_ASKED_UP = re.compile(r'\bplus qu|\baugment|\bprogress|\bhausse\b|\bmore than\b|\bsold more\b|\bsales (?:are |have |did )?(?:up\b|increas)')
_ASKED_DOWN = re.compile(r'\bmoins qu|\bbaiss|\bdiminu|\bsales (?:are |have |did )?(?:down\b|decreas|drop)')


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
    period = period_label(result.summary.get('period'), lang)
    return text.format(period=f' {period}' if period else '', days=result.summary.get('days', ''), start=_maybe_day(result.summary.get('start'), lang),
                       end=_maybe_day(result.summary.get('end'), lang))


def _sentence(u, result, language):
    """Réponse en une phrase, ou None quand la demande appelle une liste."""
    lang = _lang(language)
    texts = ONE[lang]
    if u.intent == 'COUNT':
        n = result.rows[0][0]
        return texts['count'][plural(n, lang)].format(n=number(n, lang))
    item = result.summary.get('item')
    if u.intent == 'SALES' and result.rows:
        return _sales_sentence(u, result, lang)
    if u.intent == 'PURCHASES' and result.rows:
        return _purchases_sentence(result, lang)
    if u.intent == 'COMPARE' and len(result.rows) == 2:
        return _comparison_sentence(u, result, lang)
    if not item:
        return None
    name, unit = item['name'], item['unite_mesure']
    stock, limit = item['current_stock'] or 0, item['stock_threshold'] or 0
    values = {'product': name, 'stock': quantity(stock, unit, lang), 'threshold': quantity(limit, unit, lang)}
    if u.intent == 'STOCK_VALUE' and item['price']:
        return texts['value'].format(value=money(stock * item['price'], lang), price=money(item['price'], lang), **values)
    if u.intent == 'STOCK' and _PRICE.search(u.text):
        if not item['price']:
            return texts['no_price'].format(**values)
        single = ('pièce' if lang == 'fr' else 'unit') if unit == 'pièce' else unit
        return texts['price'].format(price=money(item['price'], lang), unit=single, **values)
    if u.intent == 'STOCK':
        key = 'stock_out' if stock <= 0 else 'stock_low' if stock < limit else 'stock_ok'
        return texts[key].format(**values)
    if u.intent == 'THRESHOLD':
        return texts['under' if stock < limit else 'above'].format(**values)
    if u.intent == 'RUPTURE':
        if stock <= 0:
            return texts['rupture_out'].format(**values)
        if result.rows:
            return texts['rupture_soon'].format(date=_maybe_day(result.rows[0][4], lang), **values)
        text = texts['rupture_no'].format(**values)
        return text if result.summary.get('forecast_available', True) else f"{text} {TEXTS[lang]['no_forecast_note']}"
    if u.intent == 'SUPPLIER' and 'supplier' not in u.ids and result.rows:
        _, supplier, days = result.rows[0]
        key = 'no_supplier' if not supplier else 'supplier' if days is not None else 'supplier_nodelay'
        return texts[key].format(supplier=supplier, days=days, **values)
    if u.intent == 'CATEGORY' and result.rows:
        category = result.rows[0][1]
        return texts['category' if category else 'no_category'].format(category=category, **values)
    return None


def _head(u, result, language):
    """Première ligne d'une liste, ou None pour les intentions qui gardent leur introduction."""
    lang, s = _lang(language), result.summary
    heads = HEADS[lang]
    if u.intent == 'RUPTURE':
        out, soon = s.get('out', 0), s.get('soon', 0)
        parts = [heads['out'][plural(out, lang)].format(out=out)] if out else []
        if soon:
            parts.append(heads['soon' if out else 'soon_only'][plural(soon, lang)].format(soon=soon))
        text = f"{', '.join(parts)}."
        return text if s.get('forecast_available', True) else f"{text} {TEXTS[lang]['no_forecast_note']}"
    if u.intent not in heads or 'total' not in s:
        return None
    total, category = s['total'], s.get('category')
    return heads[u.intent][plural(total, lang)].format(
        total=number(total, lang), out=s.get('out'), low=s.get('low'), days=s.get('days'), risk=s.get('risk'),
        high=s.get('high'), period=_spaced(s.get('period'), lang), start=_maybe_day(s.get('start'), lang),
        end=_maybe_day(s.get('end'), lang), category=heads['category'].format(category=category) if category else '')


def _explanation(u, result, language):
    lang, s, texts = _lang(language), result.summary, TEXTS[_lang(language)]
    if s['explain'] == 'product':
        item, (_, stock, threshold, low, first) = s['item'], result.rows[0]
        unit = item['unite_mesure']
        text = texts['explain_product'].format(
            name=item['name'], stock=quantity(stock, unit, lang), threshold=quantity(threshold, unit, lang),
            days=s['days'], out=quantity(s['out'], unit, lang))
        if first:
            return text + texts['explain_rupture'].format(date=day(first, lang))
        return text if low is None else text + texts['explain_low'].format(low=quantity(low, unit, lang))
    (start, end), (before_start, before_end) = s['ranges']
    head = texts['explain_sales'].format(
        trend=texts['explain_down' if s['total'] < 0 else 'explain_up' if s['total'] > 0 else 'explain_flat'], start=day(start, lang), end=day(end, lang),
        before_start=day(before_start, lang), before_end=day(before_end, lang))
    labels = column_labels(result.columns, lang)
    lines = ['• ' + '  |  '.join(f'**{label}** : {cell(column, value, lang)}'
                                 for label, column, value in zip(labels, result.columns, row)) for row in result.rows]
    return '\n'.join([head, '', *lines])


def facts(u, result, language):
    """Texte complet d'une réponse factuelle. Un total restreint dit à quoi il se limite."""
    text = (_explanation if result.summary.get('explain') else _facts_text)(u, result, language)
    scope = result.summary.get('scope')
    if not scope:
        return text
    texts = TEXTS[_lang(language)]
    names = ', '.join(texts[f'scope_{kind}'].format(name=name) for kind, name in scope.items())
    note = texts['scope_purchases' if u.intent == 'PURCHASES' else 'scope_sales'].format(scope=names)
    head, separator, rows = text.partition('\n')   # la précision suit la phrase, pas le tableau
    return f'{head} {note}{separator}{rows}'


def _facts_text(u, result, language):
    sentence = _sentence(u, result, _lang(language))
    if sentence:
        return sentence
    if not result.rows:
        return _empty(u, result, language)
    lang = _lang(language)
    if u.intent == 'SHORTAGE_RISK' and 'verdict' in result.summary:
        return _verdict(result, lang)
    labels = column_labels(result.columns, lang)
    summary, head = _summary(u, result, lang), _head(u, result, lang)
    if head:
        lines = [head]
    elif u.intent in ('STOCK_VALUE', 'REFUNDS'):
        lines = [summary]
    else:
        lines = [_intro(u, result, lang), *([summary] if summary else [])]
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
