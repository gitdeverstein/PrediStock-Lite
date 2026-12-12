"""Insertion des données validées. À appeler dans une transaction.

Les documents sont insérés sans signaux métier ; les mouvements passent par `record_movement`, dans l'ordre
chronologique, avec les références qu'utilise l'application : modifier ensuite une vente ne la recompte pas.
"""
from decimal import Decimal

from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.catalogue.models import Category, Product, ProductBatch, ProduitDv, Supplier
from apps.commandes.models import (BonCommande, ContenuDans, DonneeVente, ProduitDonneeVente, Remboursement,
                                   TransactionPaiement)
from apps.stock.models import HistoriqueInventaire, HistoriqueSeuilStock, Inventaire, MouvementStock
from apps.stock.services import record_movement

from .reading import Issue
from .stock import INITIAL, MOVEMENT, PURCHASE, SALE, build_events, key
from .validation import split_list

BATCH = 500


class LoadError(Exception):
    def __init__(self, issue):
        super().__init__(str(issue))
        self.issue = issue


def _create(model, pairs, date_fields=()):
    """`bulk_create` de [(objet, date)] puis antidatage : les champs `auto_now_add` imposent l'heure courante."""
    objects = model.objects.bulk_create([obj for obj, _ in pairs], batch_size=BATCH)
    if date_fields and pairs:
        for obj, (_, when) in zip(objects, pairs):
            for name in date_fields:
                setattr(obj, name, when)
        model.objects.bulk_update(objects, date_fields, batch_size=BATCH)
    return objects


def _payment_status(paid, total):
    if total > 0 and paid >= total:
        return 'Payé'
    return 'Partiel' if paid > 0 else 'Non payé'


class Loader:
    def __init__(self, data, importer, progress=lambda done, total: None):
        self.data = data
        self.importer = importer
        self.progress = progress
        self.users = {user.username.casefold(): user for user in User.objects.all()}

    def user(self, name):
        return self.users.get(key(name), self.importer) if name else self.importer

    def run(self):
        self.references()
        self.documents()
        self.movements()
        self.refunds_and_payments()
        self.inventories()

    def references(self):
        data = self.data
        _create(Category, [(Category(name=r['nom']), None) for r in data['Categories']])
        _create(Supplier, [(Supplier(
            name=r['nom'], email=r['email'], phone=r['telephone'], address=r['adresse'], lead_time=r['delai_jours'],
            min_order_quantity=r['quantite_min'], max_order_quantity=r['quantite_max'], is_active=r['actif'],
        ), None) for r in data['Fournisseurs']])
        # Les éléments déjà présents (mode `append`) restent reliables par leur nom.
        self.categories = {key(obj.name): obj for obj in Category.objects.all()}
        self.suppliers = {key(obj.name): obj for obj in Supplier.objects.all()}
        products = _create(Product, [(Product(
            sku=r['sku'], name=r['nom'], category=self.categories.get(key(r['categorie'])),
            supplier=self.suppliers.get(key(r['fournisseur'])), description=r['description'], price=r['prix'],
            stock_threshold=r['seuil'], current_stock=0, unite_mesure=r['unite'] or 'Kg',
            est_perissable=r['perissable'], is_active=r['actif'],
        ), r['date_creation']) for r in data['Produits']], ('created_at',))
        self.products = {key(obj.sku): obj for obj in products}
        through = Supplier.products.through
        through.objects.bulk_create(
            [through(supplier_id=self.suppliers[key(name)].pk, product_id=self.products[key(r['sku'])].pk)
             for r in data['Produits'] for name in split_list(r['autres_fournisseurs'])],
            batch_size=BATCH, ignore_conflicts=True)
        variants = _create(ProduitDv, [(ProduitDv(product=self.products[key(r['produit'])],
                                                  designation=r['designation'], nombre=0),
                                        self.products[key(r['produit'])].created_at) for r in data['Variantes']],
                           ('date_creation',))
        self.variants = {(key(r['produit']), key(r['designation'])): obj for r, obj in zip(data['Variantes'], variants)}
        lots = _create(ProductBatch, [(ProductBatch(
            product=self.products[key(r['produit'])], quantity=r['quantite'], expiration_date=r['date_expiration'],
        ), r['date_creation']) for r in data['Lots']], ('created_at',))
        self.lots = {key(r['reference']): obj for r, obj in zip(data['Lots'], lots)}
        _create(HistoriqueSeuilStock, [(HistoriqueSeuilStock(
            produit=self.products[key(r['produit'])], utilisateur=self.user(r['utilisateur']),
            ancien_seuil=r['ancien_seuil'], nouveau_seuil=r['nouveau_seuil'], raison=r['raison'],
        ), r['date']) for r in data['Seuils']], ('changer_le',))

    def documents(self):
        data = self.data
        purchases = _create(BonCommande, [(BonCommande(
            numero_commande=r['numero'], fournisseur=self.suppliers.get(key(r['fournisseur'])),
            utilisateur=self.user(r['utilisateur']), status=r['statut'], mode_paiement=r['mode_paiement'],
            statut_paiement=_payment_status(r['montant_paye'], r['montant_total']),
            montant_total=r['montant_total'], montant_paye=r['montant_paye'], date_commande=r['date_commande'],
            livraison_prevue=r['livraison_prevue'], livraison_actuelle=r['livraison_actuelle'],
        ), r['date_commande']) for r in data['Achats']], ('creer_le',))
        self.purchases = {key(r['numero']): obj for r, obj in zip(data['Achats'], purchases)}
        sales = _create(DonneeVente, [(DonneeVente(
            numero_vente=r['numero'], utilisateur=self.user(r['utilisateur']), status=r['statut'],
            type_vente=r['type_vente'], mode_paiement=r['mode_paiement'],
            segment_clientele=r['segment_clientele'] or '', delai_paiement=r['delai_paiement'],
            statut_paiement='Annulé' if r['statut'] == 'Annulé'
            else _payment_status(r['montant_paye'], r['montant_total']),
            montant_total=r['montant_total'], montant_paye=r['montant_paye'],
        ), r['date']) for r in data['Ventes']], ('date_vente', 'creer_le'))
        self.sales = {key(r['numero']): obj for r, obj in zip(data['Ventes'], sales)}
        self.purchase_lines = self._lines(ContenuDans, 'Lignes_achat', 'achat', 'bon_commande', self.purchases)
        self.sale_lines = self._lines(ProduitDonneeVente, 'Lignes_vente', 'vente', 'donnee_vente', self.sales)

    def _lines(self, model, sheet, link, field, documents):
        """Renvoie {numéro de ligne du classeur: objet ligne}."""
        rows = self.data[sheet]
        lines = []
        for r in rows:
            values = {field: documents[key(r[link])], 'produit': self.products[key(r['produit'])],
                      'produit_dv': self.variants.get((key(r['produit']), key(r['variante']))),
                      'quantite': r['quantite'], 'prix_unitaire': r['prix_unitaire']}
            if model is ProduitDonneeVente:
                values['remise_applique'] = r['remise'] or Decimal(0)
            lines.append(model(**values))
        created = model.objects.bulk_create(lines, batch_size=BATCH)
        return {r['_row']: obj for r, obj in zip(rows, created)}

    def movements(self):
        events = build_events(self.data)
        written = []
        for index, event in enumerate(events):
            if index % 200 == 0:
                self.progress(index, len(events))
            try:
                written.append((record_movement(**self._movement(event)), event.when))
            except ValidationError as error:
                detail = error.detail
                message = detail[0] if isinstance(detail, list) else ' '.join(str(v[0]) for v in detail.values())
                raise LoadError(Issue(event.sheet, event.record['_row'], 'quantite', str(message)))
        for movement, when in written:
            movement.timestamp = when
        MouvementStock.objects.bulk_update([m for m, _ in written], ['timestamp'], batch_size=BATCH)
        self.progress(len(events), len(events))

    def _movement(self, event):
        record = event.record
        values = {'produit': self.products[event.sku], 'produit_dv': self.variants.get((event.sku, event.variant)),
                  'movement_type': event.kind, 'quantity': event.quantity, 'date': event.when.date()}
        if event.rank == INITIAL:
            values.update(utilisateur=self.importer, reason='Stock initial')
        elif event.rank == MOVEMENT:
            values.update(utilisateur=self.user(record['utilisateur']), reason=record['raison'],
                          referrence=f'IMP:{record["reference"]}', batch=self.lots.get(key(record['lot'])))
        elif event.rank == PURCHASE:
            line, number = self.purchase_lines[record['_row']], event.document['numero']
            values.update(utilisateur=self.user(event.document['utilisateur']), unit_price=line.prix_unitaire,
                          referrence=f'BC-LINE-{line.pk}', reason=f'Livraison BC {number}')
        elif event.rank == SALE:
            line, sale = self.sale_lines[record['_row']], self.sales[key(event.document['numero'])]
            values.update(utilisateur=sale.utilisateur, unit_price=line.prix_unitaire,
                          referrence=f'SALE-{sale.pk}-{line.pk}', reason=f'Vente {sale.numero_vente}',
                          notes=sale.type_vente)
        return values

    def refunds_and_payments(self):
        data = self.data
        documents = {'Vente': self.sales, 'Retour': self.sales, 'Achat': self.purchases}
        refunds = []
        for r in data['Remboursements']:
            document = documents[r['source_type']].get(key(r['document']))
            refunds.append((Remboursement(
                numero_transaction=r['reference'], source_type=r['source_type'],
                source_id=document.pk if document else None, produit=self.products.get(key(r['produit'])),
                quantite=r['quantite'] or Decimal(0), montant=r['montant'], raison=r['raison'],
                statut_reglement=r['statut_reglement'], notes=r['notes'],
            ), r['date']))
        created = _create(Remboursement, refunds, ('date_remboursement',))
        self.refunds = {key(r['reference']): obj for r, obj in zip(data['Remboursements'], created)}
        targets = {'Vente': ('donnee_vente', self.sales), 'Achat': ('bon_commande', self.purchases),
                   'Remboursement': ('remboursement', self.refunds)}
        payments = []
        for r in data['Paiements']:
            field, objects = targets[r['document_type']]
            payments.append((TransactionPaiement(
                montant=r['montant'], mode_paiement=r['mode_paiement'], notes=r['notes'] or '',
                **{field: objects[key(r['document'])]},
            ), r['date']))
        _create(TransactionPaiement, payments, ('date_paiement',))

    def inventories(self):
        data = self.data
        histories = _create(HistoriqueInventaire, [(HistoriqueInventaire(
            utilisateur=self.user(r['utilisateur']), etat=r['cloture'], description=r['description'] or '',
        ), r['date']) for r in data['Inventaires']], ('date',))
        by_reference = {key(r['reference']): obj for r, obj in zip(data['Inventaires'], histories)}
        lines = []
        for r in data['Lignes_inventaire']:
            variant = self.variants.get((key(r['produit']), key(r['variante'])))
            lines.append(Inventaire(
                produit=variant, produit_cache=None if variant else self.products[key(r['produit'])].name,
                historique=by_reference[key(r['inventaire'])], quantite_theo=r['quantite_theorique'],
                quantite_phy=r['quantite_physique'], ecart=r['quantite_theorique'] - r['quantite_physique']))
        Inventaire.objects.bulk_create(lines, batch_size=BATCH)
