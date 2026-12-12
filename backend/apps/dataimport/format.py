"""Format du classeur d'import complet : feuilles, colonnes et valeurs admises.

Contrat partagé par le générateur du jeu de test et par le moteur d'import. Module sans Django,
pour que `scripts/generate_test_data.py` l'utilise sans configurer le projet.
Les lignes sont reliées par des noms ou des références lisibles, jamais par des identifiants de base.
"""

FORMAT_VERSION = 1
README_SHEET = 'LISEZMOI'
#: Première cellule de `LISEZMOI` : permet de reconnaître un classeur au bon format.
FORMAT_MARKER = 'PrediStock - import complet'
#: Séparateur des listes dans une cellule (autres fournisseurs d'un produit).
LIST_SEPARATOR = ';'

ORDER_STATUSES = ('En attente', 'Livré', 'Annulé')
SALE_TYPES = ('Normal', 'Crédit')
PAYMENT_METHODS = ('Espèces', 'Virement', 'Chèque', 'Orange Money', 'YAS', 'Airtel Money', 'Autre')
MOVEMENT_TYPES = ('IN', 'OUT', 'ADJUSTMENT', 'RETURN', 'SCRAP', 'ALLOCATION')
#: Seuls types dont la quantité est signée.
SIGNED_MOVEMENT_TYPES = ('ADJUSTMENT', 'ALLOCATION')
REFUND_SOURCES = ('Vente', 'Achat', 'Retour')
REFUND_STATUSES = ('Réglé', 'Non réglé')
PAYMENT_DOCUMENTS = ('Vente', 'Achat', 'Remboursement')
YES_NO = ('oui', 'non')

#: Comptes cités par le jeu de test (identifiant, rôle), créés par `manage.py preparer_donnees_test`.
TEST_USERS = (
    ('test_admin', 'Administrateur'),
    ('test_gestionnaire', 'Gestionnaire de Stock'),
    ('test_analyste', 'Analyste de Données'),
    ('test_vendeur', 'Utilisateur'),
)

#: Feuille -> colonnes, dans l'ordre d'import. Une colonne suivie de `*` doit être remplie sur chaque ligne.
_SHEETS = {
    'Categories': 'nom*',
    'Fournisseurs': 'nom* email* telephone adresse delai_jours quantite_min quantite_max actif*',
    'Produits': ('sku* nom* categorie fournisseur autres_fournisseurs description prix* seuil* stock_initial* '
                 'stock_final_attendu unite perissable* actif* date_creation*'),
    'Variantes': 'produit* designation*',
    'Lots': 'reference* produit* quantite* date_expiration date_creation*',
    'Seuils': 'produit* date* ancien_seuil* nouveau_seuil* raison utilisateur',
    'Achats': ('numero* fournisseur utilisateur statut* mode_paiement* date_commande* livraison_prevue '
               'livraison_actuelle montant_total* montant_paye*'),
    'Lignes_achat': 'achat* produit* variante quantite* prix_unitaire*',
    'Ventes': ('numero* date* utilisateur statut* type_vente* mode_paiement* segment_clientele delai_paiement '
               'montant_total* montant_paye*'),
    'Lignes_vente': 'vente* produit* variante quantite* prix_unitaire* remise',
    'Mouvements': 'reference* date* type* produit* variante quantite* lot raison utilisateur',
    'Remboursements': ('reference* date* source_type* document produit quantite montant* raison* '
                       'statut_reglement* notes'),
    'Paiements': 'document_type* document* date* montant* mode_paiement* notes',
    'Inventaires': 'reference* date* utilisateur description cloture*',
    'Lignes_inventaire': 'inventaire* produit* variante quantite_theorique* quantite_physique*',
}

SHEETS = {name: tuple(column.rstrip('*') for column in spec.split()) for name, spec in _SHEETS.items()}
REQUIRED = {name: frozenset(column.rstrip('*') for column in spec.split() if column.endswith('*'))
            for name, spec in _SHEETS.items()}

README_ROWS = (
    (FORMAT_MARKER,),
    ('Version du format', FORMAT_VERSION),
    ('',),
    ('Une feuille par table. La première ligne porte les noms de colonnes, à ne pas modifier.',),
    ('Les lignes sont reliées par des noms et des références : SKU, numéro de document, référence.',),
    ('Aucun mot de passe et aucun compte : la colonne « utilisateur » cite un identifiant existant.',),
    ('Un identifiant inconnu est rattaché à la personne qui importe.',),
    ('',),
    ('Ordre d’import', ', '.join(SHEETS)),
    ('',),
    ('Stock',),
    ('Le stock d’un produit est son stock initial plus ses mouvements ; il ne devient jamais négatif.',),
    ('Une vente « Livré » sort le stock à sa date ; un achat « Livré » l’ajoute à sa date de livraison.',),
    ('La feuille Mouvements ne contient donc NI ventes NI achats, sinon le stock serait compté deux fois.',),
    ('À date et heure égales : achats, puis mouvements (ordre des lignes), puis ventes.',),
    ('Total d’un document = somme de ses lignes (quantité × prix - remise).',),
    ('',),
    ('Relations',),
    ('Produits.categorie -> Categories.nom ; Produits.fournisseur -> Fournisseurs.nom',),
    ('Colonnes « produit » -> Produits.sku ; « variante » -> Variantes.designation du même produit',),
    ('Lignes_achat.achat -> Achats.numero ; Lignes_vente.vente -> Ventes.numero',),
    ('Mouvements.lot -> Lots.reference ; Lignes_inventaire.inventaire -> Inventaires.reference',),
    ('Paiements.document -> numéro de vente ou d’achat, ou Remboursements.reference',),
)
