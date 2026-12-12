"""Typage des cellules : chaque convertisseur renvoie la valeur Python ou lève `CellError`."""
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.utils import timezone

from .format import (MOVEMENT_TYPES, ORDER_STATUSES, PAYMENT_DOCUMENTS, PAYMENT_METHODS, REFUND_SOURCES,
                     REFUND_STATUSES, REQUIRED, SALE_TYPES)
from .reading import Issue

DATE_FORMATS = ('%Y-%m-%d %H:%M:%S', '%Y-%m-%d %H:%M', '%Y-%m-%d', '%d/%m/%Y %H:%M', '%d/%m/%Y')


class CellError(ValueError):
    pass


def text(max_length):
    def convert(value):
        if isinstance(value, float) and value.is_integer():
            value = int(value)
        value = str(value).strip()
        if len(value) > max_length:
            raise CellError(f'Texte trop long ({len(value)} caractères, {max_length} au maximum).')
        return value
    return convert


def decimal(max_digits, places=2, *, signed=False, positive=False):
    limit = Decimal(10) ** (max_digits - places)

    def convert(value):
        if isinstance(value, bool):
            raise CellError('Nombre attendu.')
        try:
            number = Decimal(str(value).strip().replace(',', '.'))
        except InvalidOperation:
            raise CellError(f'Nombre illisible : « {value} ».')
        if not number.is_finite():
            raise CellError('Nombre illisible.')
        if number < 0 and not signed:
            raise CellError(f'La valeur ne peut pas être négative ({value}).')
        if number == 0 and (positive or signed):
            raise CellError('La valeur ne peut pas être nulle.')
        if abs(number) >= limit:
            raise CellError('Nombre trop grand.')
        if number != number.quantize(Decimal(1).scaleb(-places)):
            raise CellError(f'{places} décimales au maximum ({value}).')
        return number
    return convert


def integer(value):
    number = decimal(10, 0)(value)
    return int(number)


def moment(value):
    """Date et heure avec fuseau."""
    if isinstance(value, str):
        for pattern in DATE_FORMATS:
            try:
                value = datetime.strptime(value.strip(), pattern)
                break
            except ValueError:
                continue
    if type(value) is date:
        value = datetime(value.year, value.month, value.day)
    if not isinstance(value, datetime):
        raise CellError(f'Date illisible : « {value} » (attendu : AAAA-MM-JJ, avec ou sans heure).')
    if not 1990 <= value.year <= 2100:
        raise CellError(f'Date hors limites : {value:%Y-%m-%d}.')
    return timezone.make_aware(value) if timezone.is_naive(value) else value


def day(value):
    return timezone.localtime(moment(value)).date()


def choice(values):
    known = {value.casefold(): value for value in values}

    def convert(value):
        found = known.get(str(value).strip().casefold())
        if found is None:
            raise CellError(f'Valeur inconnue « {value} » (attendu : {", ".join(values)}).')
        return found
    return convert


def yes_no(value):
    if isinstance(value, bool):
        return value
    return choice(('oui', 'non'))(value) == 'oui'


def email(value):
    value = text(254)(value)
    try:
        validate_email(value)
    except ValidationError:
        raise CellError(f'Adresse e-mail invalide : « {value} ».')
    return value


username = text(150)
reference = text(40)
money = decimal(12, 2)
amount = decimal(12, 2, positive=True)
stock = decimal(10, 2)
quantity = decimal(10, 2, positive=True)
price = decimal(10, 2)
method = choice(PAYMENT_METHODS)
status = choice(ORDER_STATUSES)

SCHEMA = {
    'Categories': {'nom': text(200)},
    'Fournisseurs': {'nom': text(200), 'email': email, 'telephone': text(50), 'adresse': text(2000),
                     'delai_jours': integer, 'quantite_min': integer, 'quantite_max': integer, 'actif': yes_no},
    'Produits': {'sku': text(100), 'nom': text(200), 'categorie': text(200), 'fournisseur': text(200),
                 'autres_fournisseurs': text(2000), 'description': text(5000), 'prix': price, 'seuil': integer,
                 'stock_initial': stock, 'stock_final_attendu': stock, 'unite': text(50), 'perissable': yes_no,
                 'actif': yes_no, 'date_creation': moment},
    'Variantes': {'produit': text(100), 'designation': text(100)},
    'Lots': {'reference': reference, 'produit': text(100), 'quantite': integer, 'date_expiration': day,
             'date_creation': moment},
    'Seuils': {'produit': text(100), 'date': moment, 'ancien_seuil': integer, 'nouveau_seuil': integer,
               'raison': text(500), 'utilisateur': username},
    'Achats': {'numero': text(128), 'fournisseur': text(200), 'utilisateur': username, 'statut': status,
               'mode_paiement': method, 'date_commande': moment, 'livraison_prevue': moment,
               'livraison_actuelle': moment, 'montant_total': money, 'montant_paye': money},
    'Lignes_achat': {'achat': text(128), 'produit': text(100), 'variante': text(100), 'quantite': quantity,
                     'prix_unitaire': price},
    'Ventes': {'numero': text(64), 'date': moment, 'utilisateur': username, 'statut': status,
               'type_vente': choice(SALE_TYPES), 'mode_paiement': method, 'segment_clientele': text(128),
               'delai_paiement': moment, 'montant_total': money, 'montant_paye': money},
    'Lignes_vente': {'vente': text(64), 'produit': text(100), 'variante': text(100), 'quantite': quantity,
                     'prix_unitaire': price, 'remise': money},
    'Mouvements': {'reference': reference, 'date': moment, 'type': choice(MOVEMENT_TYPES), 'produit': text(100),
                   'variante': text(100), 'quantite': decimal(10, 2, signed=True), 'lot': reference,
                   'raison': text(255), 'utilisateur': username},
    'Remboursements': {'reference': text(128), 'date': moment, 'source_type': choice(REFUND_SOURCES),
                       'document': text(128), 'produit': text(100), 'quantite': quantity, 'montant': amount,
                       'raison': text(255), 'statut_reglement': choice(REFUND_STATUSES), 'notes': text(2000)},
    'Paiements': {'document_type': choice(PAYMENT_DOCUMENTS), 'document': text(128), 'date': moment,
                  'montant': amount, 'mode_paiement': method, 'notes': text(2000)},
    'Inventaires': {'reference': reference, 'date': moment, 'utilisateur': username, 'description': text(255),
                    'cloture': yes_no},
    'Lignes_inventaire': {'inventaire': reference, 'produit': text(100), 'variante': text(100),
                          'quantite_theorique': stock, 'quantite_physique': stock},
}


def parse_sheets(sheets):
    """Renvoie (données typées, erreurs). Chaque enregistrement porte son numéro de ligne sous `_row`."""
    data, issues = {}, []
    for name, rows in sheets.items():
        converters, required = SCHEMA[name], REQUIRED[name]
        data[name] = records = []
        for number, values in rows:
            record = {'_row': number}
            for column, convert in converters.items():
                value = values[column]
                if value is None or (isinstance(value, str) and not value.strip()):
                    record[column] = None
                    if column in required:
                        issues.append(Issue(name, number, column, 'Valeur obligatoire.'))
                    continue
                try:
                    record[column] = convert(value)
                except CellError as error:
                    record[column] = None
                    issues.append(Issue(name, number, column, str(error)))
            records.append(record)
    return data, issues
