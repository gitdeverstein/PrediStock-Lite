"""Noms fictifs du jeu de test. Aucune marque, personne ni entreprise réelle."""

#: (catégorie, unité, mois du pic de vente, amplitude saisonnière, périssable, articles, déclinaisons)
CATEGORIES = (
    ('Papeterie', 'pièce', 9, 0.6, False,
     ('Stylo bille', 'Cahier ligné', 'Classeur à levier', 'Surligneur', 'Gomme', 'Règle plate', 'Bloc-notes'),
     ('bleu', 'noir', 'A4', 'A5')),
    ('Informatique', 'pièce', 11, 0.3, False,
     ('Clavier filaire', 'Souris optique', 'Clé USB', 'Disque externe', 'Webcam', 'Casque audio'),
     ('16 Go', '32 Go', 'compact', 'pro')),
    ('Alimentation sèche', 'Kg', 12, 0.2, True,
     ('Riz long', 'Farine de blé', 'Sucre roux', 'Lentilles', 'Haricots rouges', 'Café moulu'),
     ('sac', 'vrac', 'premium')),
    ('Boissons', 'L', 1, 0.5, True,
     ('Eau minérale', 'Jus de mangue', 'Jus d’ananas', 'Soda citron', 'Lait UHT'),
     ('0,5 L', '1 L', '1,5 L')),
    ('Produits frais', 'Kg', 6, 0.3, True,
     ('Yaourt nature', 'Fromage à pâte dure', 'Beurre doux', 'Œufs calibrés'),
     ('lot de 4', 'lot de 12', 'familial')),
    ('Hygiène', 'pièce', 3, 0.15, False,
     ('Savon solide', 'Shampooing', 'Dentifrice', 'Gel hydroalcoolique', 'Mouchoirs'),
     ('100 ml', '250 ml', 'recharge')),
    ('Entretien', 'L', 4, 0.25, False,
     ('Lessive liquide', 'Eau de javel', 'Nettoyant sol', 'Liquide vaisselle'),
     ('1 L', '5 L', 'concentré')),
    ('Quincaillerie', 'pièce', 7, 0.35, False,
     ('Vis à bois', 'Cheville nylon', 'Ruban adhésif', 'Ampoule LED', 'Pile alcaline'),
     ('lot de 10', 'lot de 50', 'renforcé')),
    ('Textile', 'pièce', 6, 0.55, False,
     ('T-shirt coton', 'Casquette', 'Tablier de travail', 'Gants de manutention'),
     ('S', 'M', 'L', 'XL')),
    ('Matériaux', 'Kg', 8, 0.4, False,
     ('Ciment gris', 'Sable fin', 'Plâtre', 'Peinture blanche'),
     ('5 Kg', '25 Kg')),
    ('Jardinage', 'pièce', 10, 0.7, False,
     ('Arrosoir', 'Sécateur', 'Terreau', 'Semences de légumes'),
     ('petit', 'grand')),
    ('Cuisine', 'pièce', 12, 0.45, False,
     ('Casserole inox', 'Poêle', 'Verre trempé', 'Assiette creuse', 'Couteau d’office'),
     ('18 cm', '24 cm', 'lot de 6')),
)

SUPPLIER_NAMES = (
    'Comptoir Fictif du Nord', 'Grossiste Exemple Sud', 'Atelier Démonstration', 'Société Modèle & Fils (fictive)',
    'Entrepôt Test Central', 'Distribution Imaginaire', 'Négoce Factice Ouest', 'Coopérative d’Essai',
    'Import Simulation', 'Maison Prototype', 'Relais Échantillon', 'Dépôt Virtuel Est',
    'Fournitures Bac-à-Sable', 'Halle Maquette', 'Centrale Gabarit',
)

SEGMENTS = ('Particulier', 'Professionnel', 'Revendeur', 'Administration', '')
