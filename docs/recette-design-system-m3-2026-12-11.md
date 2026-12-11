# Recette manuelle : migration Material 3 du frontend

Branche `feat/design-system-m3`, 11 décembre 2026.

Cette note liste ce que les tests automatiques et les parcours scriptés n'ont pas pu vérifier. Chaque point se coche à la main, de préférence sur un environnement de recette avec une **copie** de la base.

## Déjà vérifié automatiquement

Pour situer la recette, voici ce qui est couvert :

- `npm run validate` : 64 tests (contrats, clés de traduction fr/en, pages pilotes, thème), vérification des types et build.
- ESLint : 0 erreur, 0 avertissement.
- 354 tests backend.
- Parcours navigateur sur le vrai backend : 22 pages × fr/en × 1440/390 px × clair/sombre. Aucun débordement, aucun contrôle sans nom accessible, aucune erreur JavaScript.
- Création et modification : catégorie, fournisseur, produit.
- Achat livré puis payé. Vente créée puis annulée. Vente au-delà du stock refusée.
- Entrées et sorties de stock (directes et sur variante) et PDF du bon.
- Règlement d'un remboursement et fiche d'inventaire PDF.
- Registres en cartes ou en tableau selon la largeur. Bouton du chat masqué au défilement.
- Chargement à la demande de l'anglais et du lecteur Excel.

## 1. Lecteur d'écran

Outils : NVDA avec Chrome ou Firefox sous Windows, et VoiceOver sur iPhone si possible.

- [ ] **Lien d'évitement** : au premier Tab, « Aller au contenu principal » apparaît. Entrée amène le focus sur le contenu (`#contenu-principal`).
- [ ] **Connexion** : chaque champ annonce son libellé. Une erreur (mot de passe vide, identifiants faux) est annoncée et liée au champ.
- [ ] **Barre latérale** : les groupes (Opérations, Achats & Ventes…) et la page en cours sont annoncés. Les sous-menus s'ouvrent au clavier.
- [ ] **Registres** (Achats, Ventes, Remboursements, Transactions) :
  - en tableau, les en-têtes de colonne sont lus avec les cellules ;
  - en cartes (mobile), chaque ligne de carte se lit « libellé, valeur ».
- [ ] **Fenêtres** (nouvelle vente, catégories, import fournisseurs) : le titre est annoncé à l'ouverture et le focus reste dans la fenêtre. Échap la ferme et rend le focus au bouton d'origine.
- [ ] **Notifications** (toasts de succès et d'échec) : elles sont lues sans déplacer le focus.
- [ ] **Bouton « Régler VT-… »** dans Remboursements : la référence est annoncée.
- [ ] **Bouton du chat** : nom annoncé, état ouvert ou fermé annoncé. Il reste atteignable au Tab même quand il est masqué par le défilement.
- [ ] **Langue** : après le passage en anglais dans Réglages, la synthèse change de voix (attribut `lang` de la page).

## 2. Rapports Excel, CSV et PDF

Page Rapports, en fr puis en en.

- [ ] Générer un rapport de chaque type (stocks, inventaire, utilisateurs, mouvements) en PDF et en CSV, les deux seuls formats proposés.
- [ ] **Excel retiré de la fenêtre de génération** (décision du 2026-12-11) : le backend (`apps/reports/views.py`) ne produit que du PDF et du CSV, et renvoyait un PDF quand on demandait Excel. Les rapports générés avant restent marqués « EXCEL » dans l'historique alors que ce sont des PDF. Le choix reviendra si le backend apprend à produire un `.xlsx`.
- [ ] **CSV, défaut confirmé côté backend** : le fichier commence par deux marques UTF-8 (`EF BB BF EF BB BF`), car la BOM est écrite dans le texte puis ajoutée une seconde fois par l'encodage `utf-8-sig`. À l'ouverture dans Excel, regarder si la première cellule commence par un caractère parasite. Correction côté backend : garder une seule des deux.
- [ ] **Contenu** : les données correspondent à l'écran (quantités, montants en Ar, dates). Les accents s'affichent correctement dans Excel.
- [ ] Le rapport généré apparaît dans la liste de la page sans recharger.
- [ ] Les noms de fichiers et les libellés produits par le backend restent en français même en interface anglaise (choix assumé).

## 3. Import OCR d'une fiche d'inventaire

Ce parcours n'a pas pu être scripté, car les lignes d'inventaire ne sont créées que par l'import OCR.

- [ ] Produits → préparer un inventaire, imprimer la fiche PDF (nom : « Inventaire - <description> - <date>.pdf »).
- [ ] Remplir la fiche à la main avec quelques écarts, la scanner ou la photographier, puis l'importer.
- [ ] La tâche OCR apparaît dans le suivi des traitements (bouton « Traitements »), puis se termine.
- [ ] Les lignes lues s'affichent. Les quantités mal lues peuvent être corrigées.
- [ ] Après le redressement, les stocks des produits concernés reflètent les quantités comptées.

## 4. Sécurité : en-tête CSP en production

À poser dans la configuration du **serveur web de production**, pas dans `index.html`, sinon `npm run dev` ne fonctionne plus.

- [ ] Point de départ :

  ```
  Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-ATT17thcR4eMxY34KFxt0WNDDOEEnCvDwmHn67NzWVs='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' <URL de l'API>; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
  ```

- [ ] L'empreinte correspond au script anti-flash du thème dans `index.html`. Elle est à recalculer si ce script change.
- [ ] `<URL de l'API>` = valeur de `VITE_API_URL` au moment du build.
- [ ] Vérifier `style-src` : les composants posent des styles en ligne. Retirer `'unsafe-inline'` demanderait un audit séparé.
- [ ] Ouvrir l'application avec cet en-tête et parcourir les pages principales : la console ne doit afficher aucune violation CSP.
- [ ] Vérifier en particulier :
  - le téléchargement des PDF et rapports (`blob:`) ;
  - les graphiques (Prévisions, Analyse) ;
  - le chargement de l'anglais et de l'import Excel, qui sont des fichiers chargés à la demande.

## 5. Appareils réels

- [ ] **Téléphone (Safari iOS et Chrome Android)** :
  - registres en cartes, sans défilement horizontal ;
  - le bouton du chat se masque en descendant et revient en remontant ;
  - les fenêtres sont utilisables avec le clavier virtuel ouvert.
- [ ] **Tablette en paysage** (environ 1024 px) : registres en tableau, colonne d'actions toujours visible à droite.
- [ ] **Connexion lente** (profil « 3G lente » des outils de développement) : démarrage en anglais sans écran blanc prolongé, et import Excel avec un retour visible pendant le chargement (« Analyse… »).

## 6. Limites connues, sans action attendue

- Les symboles d'unités sont des données de la base : en anglais on lit par exemple « Gigabyte (Go) ». Passer à GB/TB demanderait une migration backend.
- Les messages renvoyés par le backend restent en français.
