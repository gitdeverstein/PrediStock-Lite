# Inventaire de l'interface PrediStock et plan de nettoyage

11 décembre 2026, branche `feat/design-system-m3`. **Aucune suppression ni modification n'a été faite** : ce document attend une validation.

## Méthode

- **Base de travail** : une copie de `backend/db.sqlite3`, avec des données de démonstration (26 produits, achats, ventes, mouvements, 52 notifications). La base d'origine n'a jamais été ouverte en écriture. `backend/.env` n'a été ni lu ni affiché. L'envoi d'e-mails était remplacé par un faux serveur SMTP.
- **Comptes fictifs** : un « Utilisateur » et un « Administrateur ».
- **Navigateur** : Chrome piloté par Playwright, sur `npm run dev` (port 5173) et `runserver` (port 8000).
- **Visite** : 26 routes × 2 rôles × 2 largeurs (1440 et 390 px), soit 92 pages, avec capture d'écran pleine page, blocs visibles, console et réseau.
- **Clics** : en admin à 1440 px, chaque bouton non destructif est cliqué une fois. L'effet est classé d'après le réseau, l'URL, l'ouverture d'une fenêtre et le changement de contenu. Les suppressions, désactivations, règlements, livraisons et entraînements n'ont pas été cliqués.
- **Code** : graphe d'imports depuis `src/main.tsx`, `grep` sur chaque dépendance, liste des 191 routes Django comparée aux 72 adresses d'API trouvées dans le frontend.
- **Preuves** : les captures et données brutes sont dans `C:\Users\User\AppData\Local\Temp\claude\s\279034954649\scratchpad\inv\`. C'est un dossier temporaire, qui peut être vidé.

Légende des sources : **[vu]** = observé dans le navigateur ; **[code]** = déduit du code.

### Constats globaux [vu]

- Aucune erreur JavaScript ni requête en échec sur les 92 pages, hormis le 401 attendu sur les pages publiques (vérification de session).
- Aucun débordement horizontal à 390 px.
- Un utilisateur simple est renvoyé vers `/dashboard` depuis `/dashboard-admin` et `/admin/users`.
- Avertissement d'accessibilité dans la console : « Missing `Description` » sur les fenêtres de détail Achats et Ventes.

## 1. Carte du site

| Route | Accès | Rôle de la page |
|---|---|---|
| `/login`, `/` | public | Connexion. |
| `/register` | public, lien depuis Connexion | Inscription (rôle « Utilisateur »). |
| `/4dm1n` | public, **sans lien** (voulu) | Portail administrateur caché. |
| `*` | — | Page 404. |
| `/dashboard` | menu Tableau de bord › Principal | Ruptures, mouvements récents, graphiques. |
| `/dashboard-admin` | menu Tableau de bord › Administrateur (admin) | Journal d'activités (« Surveillance des activités »). |
| `/admin/users` | menu Système › Comptes (admin) | Gestion des comptes. |
| `/products` | menu Produits | Catalogue, analyses, inventaire périodique. |
| `/product` | **aucun lien** | Même écran que `/products`. |
| `/product/:id` | bouton « Voir » d'un produit | Fiche produit et sous-produits. |
| `/product-manager` | menu Entrées et sorties | Bons d'entrée et de sortie de stock. |
| `/stock` | menu Stock | Inventaire, mouvements, niveaux, alertes de seuil. |
| `/suppliers` | menu Fournisseurs | Liste, analyses, suivi. |
| `/forecasting` | menu Prévisions | Prévisions et recommandations. |
| `/alerts` | menu Alertes | Enregistrements `Alerte` du backend. |
| `/data` | menu Gestion des données | Imports en attente, historique, exports. |
| `/models` | menu Modèles IA | Performance et entraînement des modèles. |
| `/reports` | menu Rapports | Modèles de rapports et historique. |
| `/notifications` | menu Notifications, cloche de l'en-tête | Notifications de l'utilisateur. |
| `/settings` | menu Paramètres, menu du compte | Nom de l'entreprise et du système, langue, thème. |
| `/profile` | menu du compte uniquement | Profil de l'utilisateur. |
| `/buy-sell/achats`, `ventes`, `retours`, `analyse`, `mouvements` | menu Achats & Ventes | Bons de commande, ventes, remboursements, analyse financière, transactions. |
| Panneaux globaux | en-tête et bouton flottant | Traitements (suivi des tâches), menu du compte, cloche, assistant (chat). |

Aucune entrée du menu ne mène à une route inexistante. Seules `/product` et `/4dm1n` n'ont pas de lien, et c'est voulu pour `/4dm1n`.

## 2. Inventaire

Les écrans et boutons non listés fonctionnent [vu] : création et modification, filtres, pagination, exports, fenêtres. Le tableau ne garde que ce qui demande une décision.

| Page | Élément | Constat | Catégorie | Recommandation | Risque | Effort |
|---|---|---|---|---|---|---|
| `/notifications` + cloche | Liste, compteur « non lues », marquer lu, supprimer | [vu] « Aucune notification à afficher » et « Non lues (0) », alors que la base de travail contient 52 notifications. [code] La page et la cloche lisent `/api/notifications/`, qui est la **racine du routeur DRF** : elle renvoie `{"alertes": …, "notifications": …}`. La vraie liste est sous `/api/notifications/notifications/`. `PATCH`/`DELETE /api/notifications/{id}/` → **404** (testé). Le défaut existait déjà sur `main`. | **cassé** | réparer (adresses côté frontend) | faible | S |
| `/alerts` | Page entière | [vu] 0 alerte, et les filtres n'ont rien à filtrer. [code] Aucun code backend ne crée d'`Alerte`, seule l'administration Django le peut. Le tableau de bord (« À traiter », 13 produits) et Stock › Alertes calculent les alertes à partir des seuils, et c'est vers Stock que mène « Voir les alertes ». | **doublon / trompeur** | à décider (question 1) | moyen | S–M |
| `/product` | Route | [vu] Rendu identique à `/products` (même composant, mêmes requêtes), sans lien dans le menu. | doublon | rediriger `/product` → `/products` | faible | XS |
| `/settings` | Bloc « Informations système » (entreprise, nom du système) | [code] L'enregistrement fonctionne (`PATCH /core/settings/`), mais ces deux valeurs ne sont **affichées nulle part** dans le frontend ni utilisées par le backend. | sans effet visible | question 3 : les afficher, ou retirer le bloc | faible | S |
| `/forecasting` | « Lancer les prévisions » et « Générer des recommandations » | [vu]+[code] Les deux boutons appellent la même action (`handleLaunchPipeline` → `POST forecasting/predict/`). Le second apparaît dans l'état vide, mais son libellé ne dit pas qu'il lance tout le calcul. | doublon (voulu) | garder ; aligner le libellé | faible | XS |
| `/models` | Carte « Durée d'entraînement » | [vu] « 0,0 s » alors qu'aucun modèle n'existe ; le score, lui, affiche « — ». | trompeur (mineur) | afficher « — » sans exécution | faible | XS |
| Achats, Ventes | Fenêtre de détail | [vu] Avertissement console « Missing Description » (nom accessible incomplet). | accessibilité | ajouter une description | faible | XS |
| `/products` + `/stock` | Fenêtres d'import `ImportModal` et `ImportModalGenerer` | [code] Code presque identique : même point d'API `forecasting/data-import/`, seule la cible change (`produit` ou `generer`). `/data` fait aussi le même import. Les trois sont utiles et accessibles. | à fusionner | un seul composant paramétré par la cible | faible | S |
| `/dashboard-admin` | Libellé du menu | [vu] Le menu dit « Administrateur », la page s'intitule « Surveillance des activités ». Ce n'est pas un doublon de `/dashboard`, dont le contenu est différent. | libellé | question 4 | nul | XS |
| `/dashboard-admin` | Exports « journal » et « activités affichées » | [code] Téléchargement CSV local. Mon script ne mesure pas les téléchargements, d'où le faux « sans effet ». | utile | garder | — | — |
| `/profile` | « Modifier le profil » | [code] Active les champs. Le texte de la page ne change pas, d'où le faux « sans effet ». | utile | garder | — | — |
| `/dashboard` | « Ouvrir le suivi » | [vu] Même panneau que « Traitements » dans l'en-tête ; c'est un raccourci. | doublon (voulu) | garder | — | — |
| Assistant (chat) | Bouton flottant | [vu] Le panneau s'ouvre ; je n'ai pas testé de conversation (l'assistant appelle `forecasting/chat/`). | utile ? | question 2 | — | — |

### Pistes de départ infirmées

- **`src/App.css`** : le fichier n'existe plus.
- **`ImportDataModal`** : aucun fichier ni aucune référence.
- **Deux tableaux de bord** : ce ne sont pas des doublons (opérations d'un côté, journal d'activités de l'autre).
- **`ProductManagerPage`** : c'est la page qui assemble `ProductManagerEntree` et `ProductManagerSortie`, pas un doublon.
- **Carte « Précision des prévisions » à 94,2 %** : retirée. Il n'y a plus de chiffre codé en dur ni de `Math.random` dans `src/`.
- **Bouton Enregistrer des Paramètres** : il enregistre bien (voir la ligne Paramètres du tableau).
- **`next-themes`** : il ne fait déjà plus partie de `package.json`.

## 3. Code mort [code]

### Fichiers du frontend jamais importés

Preuve : absents du graphe d'imports depuis `src/main.tsx`, contre-vérifié par `grep`.

| Fichier | Remarque |
|---|---|
| `src/components/ActivityReport.jsx` | Seul fichier JS ; seule utilisation de `@react-pdf/renderer`. Le brief interdisait d'y toucher : **à confirmer** (question 5). |
| `src/components/ui/accordion.tsx`, `checkbox.tsx`, `collapsible.tsx`, `command.tsx`, `form.tsx`, `progress.tsx`, `slider.tsx`, `chart.tsx`, `surface.tsx` | Composants shadcn ou maison jamais rendus. |

`src/env.d.ts` et `src/types/images.d.ts` ne sont pas importés, mais ce sont des déclarations de types globales : **à garder**.

### Dépendances jamais importées

- **Aucune référence** dans `src/`, `index.html`, la config ou les CSS : `@radix-ui/react-alert-dialog`, `aspect-ratio`, `context-menu`, `hover-card`, `menubar`, `navigation-menu`, `radio-group`, `toggle`, `toggle-group`, ainsi que `date-fns`, `embla-carousel-react`, `input-otp`, `react-day-picker`, `react-resizable-panels` et `vaul`.
- **Utilisées seulement par un fichier mort**, à retirer avec lui : `@radix-ui/react-accordion`, `checkbox`, `collapsible`, `progress`, `slider`, ainsi que `cmdk` et `@react-pdf/renderer` (ce dernier est lié à `ActivityReport.jsx`).
- **À garder** : `tailwindcss-animate`, utilisée par `@plugin` dans `index.css` et par les classes `animate-in`.

### Backend : routes qu'aucun écran n'appelle

L'analyse est automatique, puis vérifiée à la main. Les variantes `.{format}` et les racines générées par DRF sont exclues.

| Route | Preuve | Avis |
|---|---|---|
| `api/commandes/contenu-dans/…` (3) | aucun appel du frontend ; couverte par des tests backend | question 6, ne pas toucher sans décision |
| `api/commandes/produit-dv/…` (3) | idem ; le frontend utilise `catalogue/produits-dv/` | question 6 |
| `api/core/pdf-historique/…` (2) | idem ; l'historique affiché vient de `core/generated-reports/` | question 6 |
| `api/accounts/token/` | aucun appel ; **sécurité** (jeton d'API), testée par `test_security_hardening` | ne pas toucher, sauf décision explicite |
| `api/notifications/notifications/…` | non appelée **à cause du défaut** ci-dessus | à utiliser (réparation) |

Côté frontend, aucun appel ne vise une route inexistante, hormis les adresses de notifications décrites plus haut.

## 4. Plan de nettoyage en lots

Chaque lot est un commit séparé. Retour arrière : `git revert <commit>`.

### Lot 1 : code mort sans impact visible

- **Fichiers** : les 9 composants `ui/*` listés plus haut, dans `src/components/ui/`, et `package.json` / `package-lock.json` pour les 16 dépendances sans aucune référence. Les 7 dépendances liées à un fichier mort partent avec lui.
- **`ActivityReport.jsx` et `@react-pdf/renderer`** : seulement si tu réponds oui à la question 5.
- **Pour l'utilisateur** : rien ne disparaît.
- **Vérifications** : `npm install`, `npm run validate`, ESLint, comparaison de la taille du build, visite rapide de toutes les routes.

### Lot 2 : doublons de routes et de composants

- **Route** : `/product` devient une redirection vers `/products` (`<Navigate replace>`), dans `src/App.tsx`.
- **Import** : `ImportModal` et `ImportModalGenerer` sont fusionnés en un seul composant qui prend la cible en paramètre. Les fichiers touchés sont `src/components/ImportModal*.tsx`, `pages/Products.tsx` et `pages/Stock.tsx`.
- **Doublon de constante** : `src/config/constants.ts` réexporte `API_BASE_URL`, et `ImportModalGenerer` est son seul utilisateur. La fusion le rend inutile.
- **Pour l'utilisateur** : l'ancienne adresse `/product` mène toujours au catalogue ; l'import se comporte comme avant.
- **Vérifications** : validate, puis un import de produits et un import de mouvements sur la base de travail.

### Lot 3 : éléments cassés, sans effet ou trompeurs

- **Notifications (réparation, défaut déjà sur `main`)** :
  - la page et la cloche lisent `/api/notifications/notifications/` ;
  - le marquage « lu » et la suppression visent `/api/notifications/notifications/{id}/` ;
  - « Tout marquer comme lu » utilise l'action `tout_marquer_lu/` du backend.

  Fichiers : `pages/Notifications.tsx` et `components/Header.tsx`. Je vérifierai visuellement la liste, le compteur, le marquage et la suppression sur la base de travail.
- **Modèles IA** : « — » au lieu de « 0,0 s » quand rien n'a encore tourné.
- **Prévisions** : un libellé qui dit qu'on lance le calcul.
- **Fenêtres de détail Achats et Ventes** : description accessible.
- **Paramètres** : selon la question 3, soit afficher le nom de l'entreprise (en-tête ou rapports), soit retirer le bloc.
- **Vérifications** : validate, `python manage.py test` (aucun changement backend n'est prévu dans ce lot), visite des pages touchées.

### Lot 4 : pages entières, uniquement après ta décision

- **`/alerts`** (question 1) : retirer la page et son entrée de menu, avec une redirection vers `/stock?vue=alertes`, ou la faire vivre en créant des `Alerte` côté backend, ce qui toucherait la logique métier.
- **Routes backend non appelées** (question 6) : retirer `contenu-dans`, `produit-dv` (commandes) et `pdf-historique`, ainsi que leurs tests. C'est une modification backend ; elle n'est à faire que si aucun client externe ne les utilise.
- **Vérifications** : validate, `python manage.py test`, visite, et redirection des anciennes adresses.

## 5. Questions pour toi

1. **Page Alertes** : rien ne crée d'`Alerte`, donc elle reste vide alors que Stock › Alertes montre les vraies ruptures. La retirer (avec redirection vers Stock › Alertes), ou la brancher sur un vrai mécanisme d'alertes côté backend ?
2. **Assistant (chat)** : est-il voulu pour la version Lite ? Il dépend du module de prévision (`forecasting/chat/`).
3. **Nom de l'entreprise et nom du système** (Paramètres) : faut-il les afficher quelque part (en-tête, rapports PDF), ou retirer le bloc ?
4. **Menu « Tableau de bord › Administrateur »** : faut-il le renommer « Journal d'activités », comme le titre de sa page ?
5. **`ActivityReport.jsx`** : jamais importé, mais protégé par le brief initial. Peut-on le supprimer avec `@react-pdf/renderer` ?
6. **Routes backend non appelées** (`commandes/contenu-dans`, `commandes/produit-dv`, `core/pdf-historique`, `accounts/token`) : un autre client (script, application mobile, intégration) les utilise-t-il ? Sans réponse, elles restent.

## Limites de cet inventaire

- Le script n'a pas ouvert chaque onglet et n'a pas cliqué à l'intérieur des fenêtres. Les formulaires avaient déjà été testés lors des vérifications précédentes de la branche.
- L'effet d'un bouton est détecté automatiquement. Un téléchargement local ou un champ qui devient modifiable passe pour « sans effet » : chaque cas de ce type a été revérifié dans le code (exports, profil).
- La recherche d'exports TypeScript inutilisés à l'intérieur des fichiers vivants n'a pas été faite de façon exhaustive.
- Les actions destructrices, l'entraînement des modèles et l'OCR n'ont pas été cliqués.

## 6. Avancement (11 décembre 2026)

| Lot | Commit | Contenu |
|---|---|---|
| 1 | `3e1ab11` | 9 composants `ui/*` et 21 dépendances inutilisées retirés. |
| 3 | `f94c625` | Notifications et cloche réparées ; « — » pour une durée inconnue ; libellé Prévisions ; descriptions des fenêtres de détail. Le bloc Paramètres attend la question 3. |
| 2 | `4752319` | Une seule fenêtre d'import (produits, mouvements) ; `/product` redirige vers `/products`. |
| 4 | `bf76761` | Q1 : `/alerts` redirige vers Stock › Alertes (page, menu et `alertService` retirés, backend inchangé). Q2 : assistant gardé. Q4 : menu « Journal d'activités ». Q5 : `ActivityReport.jsx` et `@react-pdf/renderer` supprimés. |

| Q3 | (ce commit) | Le nom de l'entreprise s'affiche sous « PrediStock » dans le menu latéral (mise à jour immédiate après enregistrement) ; les rapports PDF portent le nom de l'entreprise en en-tête et le nom du système en pied de page. |

Q6 : routes backend conservées (décision du 11 décembre 2026).
